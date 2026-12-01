#!/usr/bin/env bash
# The program end to end: options, files written, messages and exit statuses.
# Usage: cli_check.sh PROGRAM ASSETS_DIR
set -u
program=$(realpath "$1")
assets=$(realpath "$2")
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work" || exit 1
failures=0

# check DESCRIPTION COMMAND...: runs the command, ok when it succeeds
check() {
    local description=$1
    shift
    if "$@" >/dev/null 2>&1; then echo "ok    $description"; else echo "FAIL  $description"; failures=$((failures + 1)); fi
}
has() { grep -q -- "$2" "$1"; }
lacks() { ! grep -q -- "$2" "$1"; }
status_is() { local want=$1; shift; "$@" >/dev/null 2>&1; [ $? -eq "$want" ]; }

have_dot=0
command -v dot >/dev/null 2>&1 && have_dot=1

# help and mistakes
"$program" --help >help.txt 2>&1; rc=$?
check "--help exits 0 and lists -I, -O and --trees" bash -c "[ $rc -eq 0 ] && grep -q -- '-I<n>' help.txt && grep -q -- '-O, --owl' help.txt && grep -q -- '--trees' help.txt"
check "an unknown option exits 2" status_is 2 "$program" --frobnicate
check "-D21 exits 2" status_is 2 "$program" -D21
check "-I6 exits 2" status_is 2 "$program" -I6
check "a missing file exits 1" status_is 1 "$program" definitely_missing.math
"$program" definitely_missing.math >/dev/null 2>err.txt
check "the missing file is named on stderr" has err.txt "cannot open definitely_missing.math: No such file or directory"

# the owls
"$program" -O >owls.txt 2>&1; rc=$?
check "-O alone prints ten owls and exits 0" bash -c "[ $rc -eq 0 ] && [ \$(grep -o '(O,O)' owls.txt | wc -l) -eq 10 ]"
check "-O alone writes no files" bash -c "[ ! -e main.tex ] && [ ! -e program_log.html ]"

# a normal run
cp "$assets"/*.math .
"$program" simple.math --no-pdf -D3 -S4 >run.txt 2>&1; rc=$?
check "simple.math exits 0" bash -c "[ $rc -eq 0 ]"
check "the summary is printed" has run.txt "Taylor polynomial at 0: 63-51\*x+14\*x^2-x^3"
check "main.tex is written" has main.tex "\\\\documentclass"
check "program_log.html is written" has program_log.html "Differentiator log"
check "the log shows rules at the default level" has program_log.html "Product rule"
check "the log reports where it was written" has run.txt "Wrote program_log.html"
if [ $have_dot -eq 1 ]; then
    check "log_assets holds PNG pictures and their .dot sources" bash -c "[ -s log_assets/tree_001.png ] && [ -s log_assets/tree_001.dot ]"
    check "the pictures are embedded in the log" has program_log.html "data:image/png;base64"
fi

# log thresholds
"$program" simple.math --no-pdf -I0 -o t0 >/dev/null 2>&1
"$program" simple.math --no-pdf -I3 -o t3 >/dev/null 2>&1
"$program" simple.math --no-pdf -I5 -o t5 >/dev/null 2>&1
check "-I0 logs the trivial rules" has t0/program_log.html "Constant rule"
check "-I3 logs results but no rules" bash -c "grep -q 'Derivative of order 2' t3/program_log.html && ! grep -q 'Product rule' t3/program_log.html"
check "-I5 logs nothing but errors" bash -c "! grep -q 'Derivative of order' t5/program_log.html && grep -q 'Nothing to show' t5/program_log.html"
check "-I 3 (separate value) works" bash -c "'$program' simple.math --no-pdf -I 3 -o t3b >/dev/null 2>&1 && cmp -s t3/program_log.html t3b/program_log.html"
[ $have_dot -eq 1 ] && check "-I3 draws no pictures" bash -c "[ ! -e t3/log_assets ]"

# pictures
if [ $have_dot -eq 1 ]; then
    "$program" simple.math --no-pdf -o tsvg --trees svg >/dev/null 2>&1
    check "--trees svg writes SVG pictures" bash -c "[ -s tsvg/log_assets/tree_001.svg ] && grep -q 'data:image/svg+xml' tsvg/program_log.html"
fi
"$program" simple.math --no-pdf -o tnone --trees none >/dev/null 2>&1
check "--trees none writes no pictures and the log has text trees" bash -c "[ ! -e tnone/log_assets ] && grep -q 'class=\"tree\"' tnone/program_log.html"
PATH=/nonexistent "$program" simple.math -o nodot >nodot.txt 2>&1
check "without dot (and pdflatex) the run still succeeds and says so" bash -c "grep -q 'Note: Graphviz' nodot.txt && grep -q 'pdflatex was not found' nodot.txt && grep -q 'was not found' nodot/program_log.html && [ -s nodot/main.tex ]"

# outputs
"$program" simple.math --no-pdf -o nested/folder/out >/dev/null 2>&1
check "-o creates the folder for main.tex and the log" bash -c "[ -s nested/folder/out/main.tex ] && [ -s nested/folder/out/program_log.html ]"
"$program" simple.math --no-pdf --log custom.html --no-pdf -o logdir >/dev/null 2>&1
check "--log FILE chooses the log's name" bash -c "[ -s custom.html ] && [ ! -e logdir/program_log.html ]"
"$program" simple.math --no-pdf --no-log -o nolog >/dev/null 2>&1
check "--no-log writes main.tex only" bash -c "[ -s nolog/main.tex ] && [ ! -e nolog/program_log.html ] && [ ! -e nolog/log_assets ]"
"$program" simple.math --dot tree.dot --no-pdf -o dotrun >/dev/null 2>&1
check "--dot FILE writes the Graphviz source" has tree.dot "digraph expression"

# --print and -e
mkdir printdir && (cd printdir && "$program" -e 'x^3' --print -D2 >../print.txt 2>&1)
check "--print prints plain text" bash -c "grep -q '^d1 = 3\*x^2' print.txt && grep -q '^tangent = line' print.txt"
check "--print writes no files" bash -c "[ -z \"\$(ls -A printdir)\" ]"
"$program" -e 'x^2' --print --log printed.html >/dev/null 2>&1
check "--print with --log still writes the log" has printed.html "Differentiator log"
echo 'sin(x)/x' | "$program" - --print -S3 >stdin.txt 2>&1
check "'-' reads the formula from standard input" has stdin.txt "^f = sin(x)/x"
printf '# comment\n\n  x^4  \n' >commented.math
"$program" commented.math --print -D1 >commented.txt 2>&1
check "comments and blank lines are skipped in the input file" has commented.txt "^d1 = 4\*x^3"

# errors in the formula
"$program" -e 'sin(x' --no-pdf -o errdir >/dev/null 2>err.txt; rc=$?
check "a syntax error exits 1 with the column and a caret" bash -c "[ $rc -eq 1 ] && grep -q \"expected ')' at column 6\" err.txt && grep -q '^       ^' err.txt"
check "the error is in the log, and no article is written" bash -c "grep -q 'column 6' errdir/program_log.html && [ ! -e errdir/main.tex ]"
"$program" -e '<script>alert(1)</script>' --no-pdf -o hostile >/dev/null 2>&1
check "markup in the input is escaped in the log" bash -c "! grep -q '<script>alert' hostile/program_log.html && grep -q '&lt;script&gt;' hostile/program_log.html"
echo > empty.math
check "a file without an expression exits 1" status_is 1 "$program" empty.math
check "a folder as input exits 1" status_is 1 "$program" .

# limits
head -c 2000000 /dev/zero | tr '\0' ' ' >huge.math
check "a 2 MB input file is refused (exit 1)" status_is 1 "$program" huge.math
"$program" huge.math >/dev/null 2>err.txt
check "... with a message" has err.txt "larger than"
big=$(head -c 120000 /dev/zero | tr '\0' 'x')
check "a 120000 character -e is refused (exit 1)" status_is 1 "$program" -e "$big" --print
check "/dev/zero as input is refused (exit 1) instead of read forever" status_is 1 "$program" /dev/zero

# special points: not errors
"$program" -e 'ln(x)' --no-pdf -o undefined >undefined.txt 2>&1; rc=$?
check "ln(x) at 0 exits 0 and says so" bash -c "[ $rc -eq 0 ] && grep -q 'not defined at 0' undefined.txt && grep -q 'Warning\\|no Taylor expansion' undefined/program_log.html"

# safe writes: a symbolic link in the way is replaced, not followed
echo precious >victim.txt
mkdir linkdir && ln -s "$work/victim.txt" linkdir/main.tex
"$program" simple.math --no-pdf -o linkdir --no-log >/dev/null 2>&1
check "a symbolic link at main.tex is replaced and its target left alone" bash -c "[ \"\$(cat victim.txt)\" = precious ] && [ ! -L linkdir/main.tex ] && [ -s linkdir/main.tex ]"
mkdir folder_as_target && mkdir folder_as_target/main.tex
check "main.tex that is a folder is an error (exit 1)" status_is 1 "$program" simple.math --no-pdf -o folder_as_target --no-log

# a file name that looks like an option
mkdir -- -odd
"$program" simple.math --no-pdf -o -odd >/dev/null 2>&1 || "$program" simple.math --no-pdf "-o-odd" >/dev/null 2>&1
check "an output folder starting with '-' works" bash -c "[ -s ./-odd/main.tex ]"

# the article compiles when pdflatex is there
if command -v pdflatex >/dev/null 2>&1; then
    "$program" trig.math -D3 -S4 -P1 -o pdf >/dev/null 2>&1
    check "the article compiles to a PDF" bash -c "[ -s pdf/main.pdf ]"
    "$program" -e 'x^x' -P0 -o pdf0 >/dev/null 2>&1
    check "an article for a point where the derivative is undefined compiles" bash -c "[ -s pdf0/main.pdf ]"
fi

echo "$failures failure(s)"
[ $failures -eq 0 ]
