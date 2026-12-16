locals {
  conversion_check_expected = "1428-17-28T07:04:27+00:00"
  conversion_checks = {
    rest = {
      path = "/api/imperial-datetime/from-gregorian"
      body = {
        gregorianDateTime = "2026-01-01T00:00:00+09:00"
        imperialTimezone  = "+00:00"
      }
      json_path = "$.imperialDateTimeFormatted"
    }
    graphql = {
      path = "/graphql"
      body = {
        query = "query Convert($date: GregorianDateTimeString!) { fromGregorian(datetime: $date) { imperial(timezone: \"+00:00\") { formatted } } }"
        variables = {
          date = "2026-01-01T00:00:00+09:00"
        }
      }
      json_path = "$.data.fromGregorian.imperial.formatted"
    }
    mcp = {
      path = "/mcp"
      body = {
        jsonrpc = "2.0"
        id      = 1
        method  = "tools/call"
        params = {
          name = "convert_gregorian_to_imperial_datetime"
          arguments = {
            gregorianDateTime = "2026-01-01T00:00:00+09:00"
            imperialTimezone  = "+00:00"
          }
        }
      }
    }
  }
}

resource "google_monitoring_uptime_check_config" "conversion" {
  for_each     = local.conversion_checks
  display_name = "martian-${each.key}-conversion"
  timeout      = "30s"
  period       = "300s"

  http_check {
    path                = each.value.path
    port                = 443
    use_ssl             = true
    validate_ssl        = true
    request_method      = "POST"
    content_type        = "USER_PROVIDED"
    custom_content_type = "application/json"
    body                = base64encode(jsonencode(each.value.body))
    # API は Content-Length を返す。UTF-8 byte 數を base64 から求め、永久差分を防ぐ。
    headers = each.key == "mcp" ? {
      Accept           = "application/json, text/event-stream"
      "Content-Length" = tostring(floor(length(replace(base64encode(jsonencode(each.value.body)), "=", "")) * 3 / 4))
    } : null

    accepted_response_status_codes {
      status_value = 200
    }
  }
  monitored_resource {
    type = "uptime_url"
    labels = {
      project_id = var.project_id
      host       = var.site_hostname
    }
  }
  content_matchers {
    # MCP は SSE を返すため JSONPath ではなく結果欄の文字列を照合する。
    content = each.key == "mcp" ? "\"imperialDateTimeFormatted\":${jsonencode(local.conversion_check_expected)}" : jsonencode(local.conversion_check_expected)
    matcher = each.key == "mcp" ? "CONTAINS_STRING" : "MATCHES_JSON_PATH"
    dynamic "json_path_matcher" {
      for_each = each.key == "mcp" ? [] : [each.value.json_path]
      content {
        json_path    = json_path_matcher.value
        json_matcher = "EXACT_MATCH"
      }
    }
  }
}

resource "google_monitoring_alert_policy" "conversion" {
  for_each              = google_monitoring_uptime_check_config.conversion
  display_name          = "Martian ${each.key} conversion failure"
  combiner              = "OR"
  notification_channels = [google_monitoring_notification_channel.email.name]

  conditions {
    display_name = "Conversion check failed"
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
