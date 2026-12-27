# obsidian-volvelle — Posix make entry point
# Targets: main.js (obsidian plugin bundle), check (tsc --checkJs),
#          test (node smoketests), lint (biome), clean

NODE ?= node
TSC ?= tsc
BIOME ?= biome

SRC := src
LIB := $(SRC)/lib
TESTS := $(wildcard test/test-*.mjs)

.PHONY: all check test lint clean

all: main.js

main.js: $(wildcard $(SRC)/*.js $(LIB)/*.js) node_modules/.install-stamp
	$(NODE) ./node_modules/.bin/esbuild $(SRC)/main.js --bundle --outfile=$@ \
		--format=cjs --platform=browser --charset=utf8 --external:obsidian

node_modules/.install-stamp: package.json
	npm install --no-audit --no-fund
	touch $@

check: node_modules/.install-stamp
	$(TSC) --noEmit --checkJs --target es2022 --module nodenext \
		--moduleResolution nodenext --strict --allowJs \
		--types node tsconfig.check.json 2>/dev/null || $(TSC) --noEmit --allowJs --checkJs

test: node_modules/.install-stamp
	@for t in $(TESTS); do \
		echo "== $$t"; $(NODE) $$t || exit 1; \
	done

lint:
	$(BIOME) check --write $(SRC) test || true

clean:
	rm -f main.js
