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
  region  = "asia-northeast1"
}

variable "project_id" {
  type = string
}

variable "bucket_name" {
  type = string
}

variable "state_object_prefix" {
  type = string

  validation {
    condition     = length(var.state_object_prefix) > 0
    error_message = "state_object_prefix must not be empty."
  }
}

variable "backend_state_prefix" {
  type = string

  validation {
    condition     = length(var.backend_state_prefix) > 0
    error_message = "backend_state_prefix must not be empty."
  }
}

variable "noncurrent_age_days" {
  type = number

  validation {
    condition     = var.noncurrent_age_days > 0
    error_message = "noncurrent_age_days must be positive."
  }
}

variable "minimum_newer_versions" {
  type = number

  validation {
    condition     = var.minimum_newer_versions > 0
    error_message = "minimum_newer_versions must be positive."
  }
}

variable "soft_delete_retention_seconds" {
  type = number

  validation {
    condition     = var.soft_delete_retention_seconds >= 0
    error_message = "soft_delete_retention_seconds must not be negative."
  }
}

resource "google_storage_bucket" "state" {
  project                     = var.project_id
  name                        = var.bucket_name
  location                    = "ASIA-NORTHEAST1"
  storage_class               = "STANDARD"
  force_destroy               = false
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  versioning {
    enabled = true
  }

  soft_delete_policy {
    retention_duration_seconds = var.soft_delete_retention_seconds
  }

  lifecycle_rule {
    action {
      type = "Delete"
    }

    condition {
      days_since_noncurrent_time = var.noncurrent_age_days
      num_newer_versions         = var.minimum_newer_versions
      matches_prefix             = [var.state_object_prefix]
    }
  }

  lifecycle {
    prevent_destroy = true

    precondition {
      condition = (
        !startswith(var.state_object_prefix, var.backend_state_prefix) &&
        !startswith(var.backend_state_prefix, var.state_object_prefix)
      )
      error_message = "backend_state_prefix and state_object_prefix must not overlap."
    }
  }
}
