# obsidian-volvelle — POSIX make entry point
# Targets: main.js (Obsidian plugin bundle), check (tsc --checkJs),
#          test (node smoketests), lint (biome), clean

NODE ?= node
BIOME ?= biome
BIN := node_modules/.bin

SRC := src
TESTS := $(wildcard test/test-*.mjs)

.PHONY: all check test lint clean

all: main.js

main.js: $(wildcard $(SRC)/*.js $(SRC)/lib/*.js) node_modules/.install-stamp
	$(BIN)/esbuild $(SRC)/main.js --bundle --outfile=$@ \
		--format=cjs --platform=browser --charset=utf8 --external:obsidian

node_modules/.install-stamp: package.json
	npm install --no-audit --no-fund
	@npm install-scripts approve esbuild >/dev/null 2>&1 || true
	@npm rebuild esbuild >/dev/null 2>&1 || true
	touch $@

check: node_modules/.install-stamp
	$(BIN)/tsc --noEmit --checkJs --target es2022 --module nodenext \
		--moduleResolution nodenext --strict --allowJs --types node

test: node_modules/.install-stamp
	@for t in $(TESTS); do \
		echo "== $$t"; $(NODE) $$t || exit 1; \
	done

lint:
	$(BIOME) check --write $(SRC) test

clean:
	rm -f main.js
