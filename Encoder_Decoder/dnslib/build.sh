set -o errexit
set -o pipefail
set -o nounset

mkdir -p build
cd build

cmake ../src
make
./unittests
