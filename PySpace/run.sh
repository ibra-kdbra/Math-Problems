#!/usr/bin/env bash
# Start the demo, with the project's virtual environment when there is one.
# Arguments are passed on, for example: ./run.sh mandelbox --samples 2
cd "$(dirname "$0")" || exit 1
if [ -x .venv/bin/python ]; then
    exec .venv/bin/python ray_marcher_demo.py "$@"
fi
exec python3 ray_marcher_demo.py "$@"
