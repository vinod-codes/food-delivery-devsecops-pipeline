# FoodFleet — outputs printed after terraform apply.

output "instance_public_ip" {
  description = "Public IP of the Jenkins + app host."
  value       = aws_instance.host.public_ip
}

output "app_url" {
  description = "URL of the deployed FoodFleet app."
  value       = "http://${aws_instance.host.public_ip}:3000"
}

output "jenkins_url" {
  description = "URL of the Jenkins dashboard."
  value       = "http://${aws_instance.host.public_ip}:8080"
}

output "sonarqube_url" {
  description = "URL of the SonarQube dashboard."
  value       = "http://${aws_instance.host.public_ip}:9000"
}

output "vpc_id" {
  description = "ID of the created VPC."
  value       = aws_vpc.main.id
}
