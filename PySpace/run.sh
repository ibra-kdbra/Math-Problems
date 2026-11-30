#!/bin/sh
# Run the demo with the virtual environment from the README if there is one, otherwise python3.
cd "$(dirname "$0")" || exit 1
if [ -x .venv/bin/python ]; then
    exec .venv/bin/python ray_marcher_demo.py "$@"
fi
exec python3 ray_marcher_demo.py "$@"
