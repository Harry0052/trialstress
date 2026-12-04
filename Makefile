.PHONY: install fetch-data lint test build demo-assets demo-build demo e2e screenshot demo-serve
PY ?= python3
DEMO_PORT ?= 4173
export DEMO_PORT

install:
	$(PY) -m pip install -e ".[dev]"
	cd demo && npm ci

fetch-data:
	$(PY) scripts/fetch_data.py

lint:
	ruff check src tests scripts
	ruff format --check src tests scripts

test:
	pytest --cov=trialstress --cov-report=term-missing

build:
	$(PY) -m build

demo-assets: fetch-data
	$(PY) scripts/stage_demo_assets.py

demo-build: demo-assets
	cd demo && npm run build

# One command: fetch real data, stage the runtime, build, and serve at http://127.0.0.1:$(DEMO_PORT)/
demo: demo-build
	cd demo && npm run preview

e2e:
	cd demo && npm run e2e -- --trace off

screenshot:
	cd demo && npm run screenshot
