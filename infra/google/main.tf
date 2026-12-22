terraform {
  required_version = ">= 1.8.0, < 2.0.0"

  required_providers {
    google = {
      source  = "hashicorp/google"
      version = "~> 8.0"
    }
  }

  backend "gcs" {}
}

provider "google" {
  project = var.project_id
  region  = var.region
}

variable "project_id" {
  type = string
}

variable "region" {
  type    = string
  default = "asia-northeast1"
}

variable "api_image" {
  type        = string
  description = "Artifact Registry に公開したイメージの digest"

  validation {
    condition     = can(regex("@sha256:[0-9a-f]{64}$", var.api_image))
    error_message = "api_image は sha256 digest で指定してください。"
  }
}

variable "slo_collector_image_digest" {
  type        = string
  description = "SLO 集約 Job 專用イメージの digest。更新時は別途 plan を適用する。"
  default     = "sha256:03f8fe4eefe35bc1e2ffaf6220c233b137ca78ee3362e5c2c51071fc71e361c7"

  validation {
    condition     = can(regex("^sha256:[0-9a-f]{64}$", var.slo_collector_image_digest))
    error_message = "slo_collector_image_digest は sha256 digest で指定してください。"
  }
}

variable "site_hostname" {
  type = string
}

variable "notification_email" {
  type = string
}

resource "google_artifact_registry_repository" "api" {
  location      = var.region
  repository_id = "martian-api"
  format        = "DOCKER"

  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"
    condition {
      older_than = "7776000s"
      tag_state  = "ANY"
    }
  }
  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"
    most_recent_versions {
      keep_count = 30
    }
  }
  cleanup_policies {
    id     = "keep-tagged"
    action = "KEEP"
    condition {
      tag_state    = "TAGGED"
      tag_prefixes = ["keep-"]
    }
  }
}

resource "google_service_account" "api" {
  account_id   = "martian-api"
  display_name = "Martian API"
}

resource "google_cloud_run_v2_service" "api" {
  name                = "martian-api"
  location            = var.region
  deletion_protection = true
  ingress             = "INGRESS_TRAFFIC_ALL"

  template {
    service_account                  = google_service_account.api.email
    max_instance_request_concurrency = 20
    timeout                          = "30s"

    scaling {
      min_instance_count = 0
      max_instance_count = 2
    }

    containers {
      image = var.api_image
      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
        cpu_idle = true
      }
    }
  }
}

resource "google_cloud_run_v2_service_iam_member" "public" {
  project  = var.project_id
  location = var.region
  name     = google_cloud_run_v2_service.api.name
  role     = "roles/run.invoker"
  member   = "allUsers"
}

resource "google_monitoring_notification_channel" "email" {
  display_name = "Martian site email"
  type         = "email"
  labels = {
    email_address = var.notification_email
  }
}

locals {
  uptime_checks = {
    ui = {
      path    = "/"
      content = "<html"
    }
    api = {
      path    = "/api/imperial-datetime/current"
      content = "imperialDateTimeFormatted"
    }
  }
}

resource "google_monitoring_uptime_check_config" "site" {
  for_each     = local.uptime_checks
  display_name = "martian-${each.key}"
  timeout      = "30s"
  period       = "300s"
  # region enum は checker location と一對一ではない。四regionで現行の6地点を含む。
  selected_regions = [
    "USA",
    "EUROPE",
    "SOUTH_AMERICA",
    "ASIA_PACIFIC",
  ]

  http_check {
    path         = each.value.path
    port         = 443
    use_ssl      = true
    validate_ssl = true
  }
  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = var.site_hostname
    }
  }
  content_matchers {
    content = each.value.content
    matcher = "CONTAINS_STRING"
  }
}

resource "google_monitoring_alert_policy" "uptime" {
  for_each              = google_monitoring_uptime_check_config.site
  display_name          = "Martian ${each.key} uptime failure"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]

  conditions {
    display_name = "Uptime check failed"
    condition_threshold {
      filter          = "resource.type=\"uptime_url\" AND metric.type=\"monitoring.googleapis.com/uptime_check/check_passed\" AND metric.label.check_id=\"${each.value.uptime_check_id}\""
      comparison      = "COMPARISON_GT"
      threshold_value = 1
      duration        = "300s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_NEXT_OLDER"
        cross_series_reducer = "REDUCE_COUNT_FALSE"
        group_by_fields      = ["resource.label.host"]
      }
    }
  }
}

resource "google_monitoring_alert_policy" "cloud_run_5xx" {
  display_name          = "Martian API Cloud Run 5xx"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]

  documentation {
    mime_type = "text/markdown"
    content   = "Cloud Run の 5xx を檢知しました。Cloud Run の request logs、revision、外形監視の狀態を確認してください。"
  }

  conditions {
    display_name = "Cloud Run で 5xx が發生"
    condition_threshold {
      filter          = "resource.type=\"cloud_run_revision\" AND resource.label.service_name=\"${google_cloud_run_v2_service.api.name}\" AND resource.label.location=\"${var.region}\" AND metric.type=\"run.googleapis.com/request_count\" AND metric.label.response_code_class=\"5xx\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0
      duration        = "0s"
      aggregations {
        alignment_period     = "300s"
        per_series_aligner   = "ALIGN_SUM"
        cross_series_reducer = "REDUCE_SUM"
        group_by_fields      = ["resource.label.service_name", "resource.label.location"]
      }
    }
  }
}

output "api_url" {
  value = google_cloud_run_v2_service.api.uri
}
