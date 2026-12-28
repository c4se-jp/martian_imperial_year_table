locals {
  cloud_run_usage_metrics = [
    {
      name = "CPU"
      type = "run.googleapis.com/container/cpu/utilizations"
    },
    {
      name = "memory"
      type = "run.googleapis.com/container/memory/utilizations"
    },
  ]
}

resource "google_monitoring_dashboard" "resource_usage" {
  dashboard_json = jsonencode({
    displayName = "Martian resource usage"
    gridLayout = {
      columns = "1"
      widgets = [
        {
          title = "Cloud Run の request 數と 5xx（5 分集約）"
          xyChart = {
            dataSets = [
              {
                legendTemplate = "all requests"
                plotType       = "LINE"
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\" AND resource.label.service_name=\"${google_cloud_run_v2_service.api.name}\" AND resource.label.location=\"${var.region}\" AND metric.type=\"run.googleapis.com/request_count\""
                    aggregation = {
                      alignmentPeriod    = "300s"
                      perSeriesAligner   = "ALIGN_SUM"
                      crossSeriesReducer = "REDUCE_SUM"
                    }
                  }
                }
              },
              {
                legendTemplate = "5xx requests"
                plotType       = "LINE"
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\" AND resource.label.service_name=\"${google_cloud_run_v2_service.api.name}\" AND resource.label.location=\"${var.region}\" AND metric.type=\"run.googleapis.com/request_count\" AND metric.label.response_code_class=\"5xx\""
                    aggregation = {
                      alignmentPeriod    = "300s"
                      perSeriesAligner   = "ALIGN_SUM"
                      crossSeriesReducer = "REDUCE_SUM"
                    }
                  }
                }
              },
            ]
            yAxis = {
              label = "requests / 5 min"
              scale = "LINEAR"
            }
          }
        },
        {
          title = "Cloud Run の CPU / memory 使用率（5 分 p95、revision / container 最大値）"
          xyChart = {
            dataSets = [
              for metric in local.cloud_run_usage_metrics : {
                legendTemplate = metric.name
                plotType       = "LINE"
                timeSeriesQuery = {
                  timeSeriesFilter = {
                    filter = "resource.type=\"cloud_run_revision\" AND resource.label.service_name=\"${google_cloud_run_v2_service.api.name}\" AND resource.label.location=\"${var.region}\" AND metric.type=\"${metric.type}\""
                    aggregation = {
                      alignmentPeriod    = "300s"
                      perSeriesAligner   = "ALIGN_PERCENTILE_95"
                      crossSeriesReducer = "REDUCE_MAX"
                    }
                  }
                }
              }
            ]
            yAxis = {
              label = "%"
              scale = "LINEAR"
            }
          }
        },
        {
          title = "Firebase Hosting の送信量（5 分集約）"
          xyChart = {
            dataSets = [{
              legendTemplate = "sent bytes"
              plotType       = "LINE"
              timeSeriesQuery = {
                timeSeriesFilter = {
                  filter = "resource.type=\"firebase_domain\" AND resource.label.domain_name=\"${var.site_hostname}\" AND metric.type=\"firebasehosting.googleapis.com/network/sent_bytes_count\""
                  aggregation = {
                    alignmentPeriod    = "300s"
                    perSeriesAligner   = "ALIGN_SUM"
                    crossSeriesReducer = "REDUCE_SUM"
                  }
                }
              }
            }]
            yAxis = {
              label = "bytes / 5 min"
              scale = "LINEAR"
            }
          }
        },
      ]
    }
  })
}
