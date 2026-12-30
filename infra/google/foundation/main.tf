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

resource "google_project_iam_custom_role" "artifact_registry_tag_deleter" {
  project     = var.project_id
  role_id     = "artifactRegistryTagDeleter"
  title       = "Artifact Registry tag deleter"
  description = "Deploy workflow が保持用 tag を付け替へるための最小権限。"
  stage       = "GA"
  permissions = ["artifactregistry.tags.delete"]
}

resource "google_artifact_registry_repository_iam_member" "deploy_tag_deleter" {
  project    = var.project_id
  location   = var.region
  repository = "martian-api"
  role       = google_project_iam_custom_role.artifact_registry_tag_deleter.name
  member     = "serviceAccount:${var.deploy_service_account}"
}
