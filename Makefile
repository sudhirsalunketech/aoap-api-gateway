.PHONY: install clean-install run build format dcu dcd help
.DEFAULT_GOAL := help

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
	@echo "  dcu               Docker Compose up"
	@echo "  dcd               Docker Compose down"
	@echo "  help              Show this help message"
