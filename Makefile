.PHONY: all bridge pdx package test test-catalog test-alerts test-recording verify
all: package
bridge:
	npm run build
pdx:
	python3 scripts/build.py
package: pdx
	npm run package
test:
	npm test
test-catalog:
	python3 tests/catalog.py
test-alerts:
	lua tests/alerts.lua
test-recording:
	lua tests/recording.lua
verify: test test-alerts test-recording
	lua tests/pairing.lua
