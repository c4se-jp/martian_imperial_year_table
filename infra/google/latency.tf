resource "google_monitoring_dashboard" "latency" {
  dashboard_json = jsonencode({
    displayName = "Martian latency"
    gridLayout = {
      # Monitoring API は columns を int64 の JSON 文字列で返す。
      columns = "1"
      widgets = [
        {
          title = "Cloud Run コンテナ內遲延: revision ごとの p95 の最大値"
          xyChart = {
            dataSets = [{
              plotType = "LINE"
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type=\"cloud_run_revision\" AND resource.label.service_name=\"${google_cloud_run_v2_service.api.name}\" AND resource.label.location=\"${var.region}\" AND metric.type=\"run.googleapis.com/request_latencies\""
                  aggregation = {
                    alignmentPeriod    = "300s"
                    perSeriesAligner   = "ALIGN_PERCENTILE_95"
                    crossSeriesReducer = "REDUCE_MAX"
                  }
                }
              }
            }]
            yAxis = {
              label = "ms"
              scale = "LINEAR"
            }
          }
        },
        {
          title = "公開 URL の外形監視遲延: checker の最大値"
          xyChart = {
            dataSets = [
              for key in ["ui", "api"] : {
                legendTemplate = key
                plotType       = "LINE"
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"uptime_url\" AND metric.type=\"monitoring.googleapis.com/uptime_check/request_latency\" AND metric.label.check_id=\"${google_monitoring_uptime_check_config.site[key].uptime_check_id}\""
                    aggregation = {
                      alignmentPeriod    = "300s"
                      perSeriesAligner   = "ALIGN_MAX"
                      crossSeriesReducer = "REDUCE_MAX"
                    }
                  }
                }
              }
            ]
            yAxis = {
              label = "ms"
              scale = "LINEAR"
            }
          }
        }
      ]
    }
  })
}
