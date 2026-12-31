locals {
  slo_services = {
    ui = {
      display_name = "Martian UI"
      check_id     = google_monitoring_uptime_check_config.site["ui"].uptime_check_id
    }
    rest = {
      display_name = "Martian REST API"
      check_id     = google_monitoring_uptime_check_config.site["api"].uptime_check_id
    }
  }
}

resource "google_monitoring_metric_descriptor" "slo_window_good" {
  type         = "custom.googleapis.com/martian_slo/window_good"
  metric_kind  = "GAUGE"
  value_type   = "BOOL"
  display_name = "Martian SLO window good"
  description  = "Five-minute UI or REST window; true when fewer than two uptime checkers fail and all six report."

  labels {
    key         = "service"
    value_type  = "STRING"
    description = "SLO service: ui or rest."
  }
}

resource "google_monitoring_metric_descriptor" "slo_window_data_complete" {
  type         = "custom.googleapis.com/martian_slo/window_data_complete"
  metric_kind  = "GAUGE"
  value_type   = "BOOL"
  display_name = "Martian SLO window data complete"
  description  = "True when the five-minute window has one unambiguous result from each expected uptime checker."

  labels {
    key         = "service"
    value_type  = "STRING"
    description = "SLO service: ui or rest."
  }
}

resource "google_monitoring_custom_service" "slo" {
  for_each     = local.slo_services
  service_id   = "martian-${each.key}"
  display_name = each.value.display_name
  user_labels  = { managed_by = "opentofu" }
}

resource "google_monitoring_slo" "availability" {
  for_each            = local.slo_services
  service             = google_monitoring_custom_service.slo[each.key].service_id
  slo_id              = "availability-30d"
  display_name        = "30-day availability"
  goal                = 0.99
  rolling_period_days = 30

  windows_based_sli {
    window_period          = "300s"
    good_bad_metric_filter = "resource.type=\"global\" AND metric.type=\"${google_monitoring_metric_descriptor.slo_window_good.type}\" AND metric.label.service=\"${each.key}\""
  }
}

resource "google_service_account" "slo_collector" {
  account_id   = "martian-slo-collector"
  display_name = "Martian SLO metric collector"
}

resource "google_project_iam_member" "slo_collector_monitoring_viewer" {
  project = var.project_id
  role    = "roles/monitoring.viewer"
  member  = "serviceAccount:${google_service_account.slo_collector.email}"
}

resource "google_project_iam_member" "slo_collector_metric_writer" {
  project = var.project_id
  role    = "roles/monitoring.metricWriter"
  member  = "serviceAccount:${google_service_account.slo_collector.email}"
}

resource "google_cloud_run_v2_job" "slo_collector" {
  name                = "martian-slo-collector"
  location            = var.region
  deletion_protection = true

  template {
    task_count  = 1
    parallelism = 1

    template {
      service_account = google_service_account.slo_collector.email
      max_retries     = 1
      timeout         = "300s"

      containers {
        image = "${var.region}-docker.pkg.dev/${var.project_id}/martian-api/slo-collector@${var.slo_collector_image_digest}"
        env {
          name  = "PROJECT_ID"
          value = var.project_id
        }
        env {
          name  = "EXPECTED_CHECKER_COUNT"
          value = "6"
        }
        env {
          name  = "UI_UPTIME_CHECK_ID"
          value = local.slo_services.ui.check_id
        }
        env {
          name  = "REST_UPTIME_CHECK_ID"
          value = local.slo_services.rest.check_id
        }
        resources {
          limits = {
            cpu    = "1"
            memory = "512Mi"
          }
        }
      }
    }
  }
}

resource "google_service_account" "slo_scheduler" {
  account_id   = "martian-slo-scheduler"
  display_name = "Martian SLO Cloud Scheduler"
}

resource "google_project_service" "cloud_scheduler" {
  project            = var.project_id
  service            = "cloudscheduler.googleapis.com"
  disable_on_destroy = false
}

resource "google_cloud_run_v2_job_iam_member" "slo_scheduler_invoker" {
  project  = var.project_id
  location = google_cloud_run_v2_job.slo_collector.location
  name     = google_cloud_run_v2_job.slo_collector.name
  role     = "roles/run.invoker"
  member   = "serviceAccount:${google_service_account.slo_scheduler.email}"
}

resource "google_cloud_scheduler_job" "slo_collector" {
  name             = "martian-slo-collector"
  description      = "15分ごとに五分窗の外形監視結果を集約してSLO指標を書き込む。"
  schedule         = "*/15 * * * *"
  time_zone        = "Etc/UTC"
  region           = var.region
  attempt_deadline = "320s"
  depends_on       = [google_project_service.cloud_scheduler]

  retry_config {
    retry_count          = 1
    max_retry_duration   = "300s"
    min_backoff_duration = "30s"
    max_backoff_duration = "60s"
    max_doublings        = 1
  }

  http_target {
    http_method = "POST"
    uri         = "https://run.googleapis.com/v2/projects/${var.project_id}/locations/${var.region}/jobs/${google_cloud_run_v2_job.slo_collector.name}:run"

    oauth_token {
      service_account_email = google_service_account.slo_scheduler.email
      scope                 = "https://www.googleapis.com/auth/cloud-platform"
    }
  }
}

resource "google_monitoring_alert_policy" "slo_data_incomplete" {
  for_each              = local.slo_services
  display_name          = "Martian ${each.key} SLO input data incomplete"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]

  documentation {
    mime_type = "text/markdown"
    content   = "SLOの5分窗で6地點すべての明確な測定値を取得できませんでした。外形監視とSLO集約Jobのログを確認してください。"
  }

  conditions {
    display_name = "One or more checker results are missing or conflicting"
    condition_threshold {
      filter          = "resource.type=\"global\" AND metric.type=\"${google_monitoring_metric_descriptor.slo_window_data_complete.type}\" AND metric.label.service=\"${each.key}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"

      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
      }
    }
  }
}

resource "google_monitoring_alert_policy" "slo_collector_absent" {
  for_each              = local.slo_services
  display_name          = "Martian ${each.key} SLO collector stopped"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]

  documentation {
    mime_type = "text/markdown"
    content   = "SLO集約指標が30分以上屆いてゐません。Cloud Scheduler、Cloud Run Job、Monitoring API の狀態を確認してください。Job 復舊後に補完できる缺けた窗は直近 24 時閒分までです。それより古い窗は補完されず、30 日 SLO のデータ被覆に穴が殘るため、十分な被覆が戾るまで SLO 値を可用性の判定に使はないでください。"
  }

  conditions {
    display_name = "SLO collector metric absent for 30 minutes"
    condition_absent {
      filter   = "resource.type=\"global\" AND metric.type=\"${google_monitoring_metric_descriptor.slo_window_good.type}\" AND metric.label.service=\"${each.key}\""
      duration = "1800s"

      aggregations {
        alignment_period   = "300s"
        per_series_aligner = "ALIGN_NEXT_OLDER"
      }
    }
  }
}
