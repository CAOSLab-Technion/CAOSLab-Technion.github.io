# Convenience targets; everything also works with plain `python3 build.py`.

.PHONY: build serve pdf clean

build:
	python3 build.py

serve:
	python3 build.py --serve

# Compile every project page to PDF with pdflatex (needs a TeX installation).
pdf:
	cd content/projects && for f in [!_]*.tex; do latexmk -pdf -interaction=nonstopmode "$$f"; done

clean:
	rm -rf _site
	cd content/projects && latexmk -C >/dev/null 2>&1 || true
