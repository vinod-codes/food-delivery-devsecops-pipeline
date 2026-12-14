# FoodFleet — input variables.
# Copy terraform.tfvars.example to terraform.tfvars and fill in YOUR values.
# Never commit terraform.tfvars (it is git-ignored) and never put real
# credentials, keys or passwords in any .tf file.

variable "aws_region" {
  description = "AWS region for all resources."
  type        = string
  default     = "ap-south-1"
}

variable "project_name" {
  description = "Name prefix used for tags and resource names."
  type        = string
  default     = "foodfleet"
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC."
  type        = string
  default     = "10.0.0.0/16"
}

variable "public_subnet_cidr" {
  description = "CIDR block for the public subnet (Jenkins + app host)."
  type        = string
  default     = "10.0.1.0/24"
}

variable "private_subnet_cidr" {
  description = "CIDR block for the private subnet (reserved for a future database tier; no internet route)."
  type        = string
  default     = "10.0.2.0/24"
}

variable "instance_type" {
  description = "EC2 instance type. Jenkins + SonarQube + Docker together need at least 8 GB RAM, so do not go below t3.large."
  type        = string
  default     = "t3.large"
}

variable "root_volume_size_gb" {
  description = "Size of the EC2 root EBS volume in GB."
  type        = number
  default     = 30
}

variable "key_name" {
  description = "Name of an existing EC2 key pair for SSH access. Leave empty to skip key-based SSH (use SSM Session Manager instead)."
  type        = string
  default     = ""
}

variable "allowed_ssh_cidr" {
  description = "CIDR allowed to SSH into the instance. REQUIRED: set this to your own public IP, e.g. 203.0.113.10/32. Never leave SSH open to the world."
  type        = string
}

variable "allowed_ui_cidr" {
  description = "CIDR allowed to reach Jenkins (8080), SonarQube (9000) and the app (3000). REQUIRED: set this to your office/VPN CIDR, e.g. 203.0.113.10/32 — never 0.0.0.0/0 for admin UIs."
  type        = string

  validation {
    condition     = var.allowed_ui_cidr != "0.0.0.0/0" && var.allowed_ui_cidr != "::/0"
    error_message = "allowed_ui_cidr must not be 0.0.0.0/0 or ::/0: Jenkins and SonarQube are admin UIs and must never be open to the whole internet. Use your office/VPN CIDR, e.g. 203.0.113.10/32."
  }
}
