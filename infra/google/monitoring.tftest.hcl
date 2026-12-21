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

run "latency_dashboard" {
  command = plan

  assert {
    condition = (
      length(jsondecode(google_monitoring_dashboard.latency.dashboard_json).gridLayout.widgets) == 2 &&
      jsondecode(google_monitoring_dashboard.latency.dashboard_json).gridLayout.columns == "1" &&
      strcontains(jsondecode(google_monitoring_dashboard.latency.dashboard_json).gridLayout.widgets[0].xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilter.filter, "run.googleapis.com/request_latencies") &&
      jsondecode(google_monitoring_dashboard.latency.dashboard_json).gridLayout.widgets[0].xyChart.dataSets[0].timeSeriesQuery.timeSeriesFilter.aggregation.perSeriesAligner == "ALIGN_PERCENTILE_95" &&
      length(jsondecode(google_monitoring_dashboard.latency.dashboard_json).gridLayout.widgets[1].xyChart.dataSets) == 2
    )
    error_message = "遲延 dashboard の設定が期待と異なります。"
  }
}

run "conversion_checks" {
  command = plan

  assert {
    condition = alltrue([
      for key, check in google_monitoring_uptime_check_config.conversion :
      check.period == "300s" &&
      check.http_check[0].request_method == "POST" &&
      check.http_check[0].custom_content_type == "application/json" &&
      check.http_check[0].accepted_response_status_codes[0].status_value == 200 &&
      jsondecode(base64decode(check.http_check[0].body)) == local.conversion_checks[key].body &&
      (key == "mcp" ? (
        check.http_check[0].headers["Accept"] == "application/json, text/event-stream" &&
        check.http_check[0].headers["Content-Length"] == "195" &&
        check.content_matchers[0].matcher == "CONTAINS_STRING" &&
        check.content_matchers[0].content == "\"imperialDateTimeFormatted\":${jsonencode(local.conversion_check_expected)}" &&
        length(check.content_matchers[0].json_path_matcher) == 0
        ) : (
        check.content_matchers[0].matcher == "MATCHES_JSON_PATH" &&
        check.content_matchers[0].content == jsonencode(local.conversion_check_expected) &&
        check.content_matchers[0].json_path_matcher[0].json_path == local.conversion_checks[key].json_path
      )) &&
      google_monitoring_alert_policy.conversion[key].conditions[0].condition_threshold[0].threshold_value == 1 &&
      google_monitoring_alert_policy.conversion[key].conditions[0].condition_threshold[0].duration == "300s"
    ])
    error_message = "API 變換監視の設定が期待と異なります。"
  }
}
