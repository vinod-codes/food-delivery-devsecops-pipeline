# FoodFleet — EC2 instance.
#
# DESIGN: one host runs everything (Jenkins, SonarQube, Trivy, Docker and the
# FoodFleet app container). This keeps the demo cheap and simple. It is NOT a
# production layout: in production Jenkins, SonarQube and the app would each
# live on separate hosts or managed services.
#
# Cost warning: a t3.large running 24/7 costs roughly Rs 5,500-6,500 a month
# in ap-south-1. Run it only while you are working on the project, then
# destroy it with scripts/destroy.sh.

data "aws_ami" "ubuntu" {
  most_recent = true
  owners      = ["099720109477"] # Canonical

  # Ubuntu 24.04 LTS (Noble); its images use the hvm-ssd-gp3 prefix.
  filter {
    name   = "name"
    values = ["ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-amd64-server-*"]
  }

  filter {
    name   = "architecture"
    values = ["x86_64"]
  }

  filter {
    name   = "virtualization-type"
    values = ["hvm"]
  }
}

resource "aws_instance" "host" {
  ami                    = data.aws_ami.ubuntu.id
  instance_type          = var.instance_type
  subnet_id              = aws_subnet.public.id
  vpc_security_group_ids = [aws_security_group.host.id]
  iam_instance_profile   = aws_iam_instance_profile.host.name
  key_name               = var.key_name != "" ? var.key_name : null

  # Require IMDSv2 session tokens so a plain GET (or an SSRF bug in
  # anything on this host) cannot read instance credentials.
  metadata_options {
    http_endpoint               = "enabled"
    http_tokens                 = "required"
    http_put_response_hop_limit = 1
  }

  root_block_device {
    volume_size = var.root_volume_size_gb
    volume_type = "gp3"
    encrypted   = true
  }

  # Installs Docker, Java 21, Jenkins, Node.js 24, SonarQube, PostgreSQL and Trivy on first boot.
  user_data = file("${path.module}/../scripts/install-tools.sh")

  tags = {
    Name = "${var.project_name}-host"
  }
}
