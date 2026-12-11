mock_provider "google" {}

variables {
  project_id         = "test-project"
  region             = "asia-northeast1"
  api_image          = "example.invalid/api@sha256:0000000000000000000000000000000000000000000000000000000000000000"
  site_hostname      = "example.invalid"
  notification_email = "test@example.invalid"
}

run "cloud_run_5xx_alert" {
  command = plan

  assert {
    condition = (
      google_monitoring_alert_policy.cloud_run_5xx.conditions[0].condition_threshold[0].threshold_value == 0 &&
      google_monitoring_alert_policy.cloud_run_5xx.conditions[0].condition_threshold[0].duration == "0s" &&
      strcontains(google_monitoring_alert_policy.cloud_run_5xx.conditions[0].condition_threshold[0].filter, "response_code_class=\"5xx\"") &&
      google_monitoring_alert_policy.cloud_run_5xx.conditions[0].condition_threshold[0].aggregations[0].per_series_aligner == "ALIGN_SUM" &&
      google_monitoring_alert_policy.cloud_run_5xx.conditions[0].condition_threshold[0].aggregations[0].cross_series_reducer == "REDUCE_SUM"
    )
    error_message = "Cloud Run 5xx の通知條件が期待と異なります。"
  }
}
