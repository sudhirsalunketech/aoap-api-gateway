.PHONY: install clean-install run build format c-build c-push dcu dcd help
.DEFAULT_GOAL := help

# Dynamic version (default fallback)
IMG_VERSION ?= 0.0.1
DATA_LAYER_VERSION ?= 0.0.1
IMAGE_TAG = aoap/aoap:aoap-api-gateway-$(IMG_VERSION)

install:
	@echo "Installing dependencies..."
	@npm install

clean-install:
	@echo "Cleaning and installing dependencies..."
	@rm -rf node_modules package-lock.json
	@npm install

run:
	@echo "Starting service..."
	@npm run start:dev

build:
	@echo "Building service..."
	@npm run build

format:
	@echo "Formatting code..."
	@npm run format

c-build:
	@echo "Docker building service with tag $(IMAGE_TAG)..."
	@docker build --build-arg DATA_LAYER_VERSION=$(DATA_LAYER_VERSION) -t $(IMAGE_TAG) .

c-push:
	@echo "Docker pushing service with tag $(IMAGE_TAG)..."
	@docker push $(IMAGE_TAG)

dcu:
	@echo "Starting service in container..."
	@docker compose up -d

dcd:
	@echo "Stopping service in container..."
	@docker compose down

help:
	@echo "Available targets:"
	@echo "  install           Install dependencies"
	@echo "  clean-install     Clean and install dependencies"
	@echo "  run               Run service"
	@echo "  build             Build service"
	@echo "  format            Format code"
	@echo "  c-build           Docker build service (IMG_VERSION=... and DATA_LAYER_VERSION=...)"
	@echo "  c-push            Docker push service (IMG_VERSION=...)"
	@echo "  dcu               Docker Compose up"
	@echo "  dcd               Docker Compose down"
	@echo "  help              Show this help message"
