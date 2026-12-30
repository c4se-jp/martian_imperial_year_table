variable "project_id" {
  type = string
}

variable "region" {
  type = string
}

variable "deploy_service_account" {
  type        = string
  description = "deploy service accountの完全なemail（name@project.iam.gserviceaccount.com）"

  validation {
    condition     = can(regex("^[^@]+@[^@]+\\.iam\\.gserviceaccount\\.com$", var.deploy_service_account))
    error_message = "deploy_service_accountは完全なservice account emailで指定してください。"
  }
}
