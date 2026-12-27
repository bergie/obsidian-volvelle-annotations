# obsidian-volvelle — POSIX make entry point
# Layout: lib/ (shared pure modules), plugins/<name>/ (one Obsidian plugin each)
# Targets: main.js (annotations plugin bundle), check (tsc --checkJs),
#          test (node smoketests), lint (biome), clean

NODE ?= node
BIOME ?= $(BIN)/biome
BIN := node_modules/.bin

LIB := $(wildcard lib/*.js)
PLUG := plugins/annotations
UI := $(wildcard $(PLUG)/src/*.js)
TESTS := $(wildcard test/test-*.mjs)

.PHONY: all check test lint clean

all: $(PLUG)/main.js

$(PLUG)/main.js: $(UI) $(LIB) node_modules/.install-stamp
	$(BIN)/esbuild $(PLUG)/src/main.js --bundle --outfile=$@ \
		--format=cjs --platform=browser --charset=utf8 \
		--external:obsidian --external:electron \
		--external:@codemirror/state --external:@codemirror/view \
		--external:@codemirror/language --external:@codemirror/commands \
		--external:@codemirror/search --external:@codemirror/autocomplete \
		--external:@lezer/common --external:@lezer/highlight --external:@lezer/lr

node_modules/.install-stamp: package.json
	npm install --no-audit --no-fund
	@npm install-scripts approve esbuild >/dev/null 2>&1 || true
	@npm rebuild esbuild >/dev/null 2>&1 || true
	touch $@

check: node_modules/.install-stamp
	$(BIN)/tsc --noEmit --checkJs --target es2022 --module nodenext \
		--moduleResolution nodenext --strict --allowJs --types node

test: node_modules/.install-stamp $(PLUG)/main.js
	@for t in $(TESTS); do \
		echo "== $$t"; $(NODE) $$t || exit 1; \
	done

lint:
	$(BIOME) check --write lib $(PLUG)/src test

clean:
	rm -f $(PLUG)/main.js
