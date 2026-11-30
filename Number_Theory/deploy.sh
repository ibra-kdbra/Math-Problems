#!/usr/bin/env bash
# Number Theory Explorer - release build and Linux packaging.
#
# Usage:  ./deploy.sh
#
# Builds a Release, runs the tests, installs the application into an AppDir and packages it.
# Everything is written below build/ (ignored by git); no tracked file is modified.
#
# Environment variables (all optional):
#   BUILD_DIR      build directory                       (default: build/release)
#   DIST_DIR       where the packages are written        (default: build/dist)
#   QT_ROOT_DIR    a Qt 6 installation that is not a system package, e.g. ~/Qt/6.8.0/gcc_64
#                  (passed to CMake as CMAKE_PREFIX_PATH; an existing CMAKE_PREFIX_PATH also works)
#   LINUXDEPLOY    the linuxdeploy executable            (default: linuxdeploy on PATH)
#
# With linuxdeploy and its Qt plugin (linuxdeploy-plugin-qt on PATH) the Qt libraries, platform
# plugins and QML modules are copied into the AppDir, and the result is an AppImage and a tarball
# that run on machines without Qt. Without linuxdeploy the tarball contains only the program and
# needs the Qt 6 runtime packages listed in README.md.

set -euo pipefail

cd "$(dirname "$0")"

PROJECT_NAME="NumberTheoryGUI"
VERSION="1.0.0"
BUILD_DIR="${BUILD_DIR:-build/release}"
DIST_DIR="${DIST_DIR:-build/dist}"
LINUXDEPLOY="${LINUXDEPLOY:-linuxdeploy}"
PACKAGE="${PROJECT_NAME}-${VERSION}-linux-x86_64"
APPDIR="${DIST_DIR}/AppDir"

info() { printf '[INFO] %s\n' "$1"; }
warn() { printf '[WARN] %s\n' "$1" >&2; }
fail() { printf '[ERROR] %s\n' "$1" >&2; exit 1; }
header() { printf '\n==== %s ====\n' "$1"; }

check_prerequisites() {
    header "Checking prerequisites"
    command -v cmake > /dev/null || fail "CMake not found: install cmake 3.16 or newer."
    command -v c++ > /dev/null || command -v g++ > /dev/null || command -v clang++ > /dev/null ||
        fail "No C++ compiler found: install g++ or clang++."
    info "cmake and a C++ compiler found (CMake reports a missing Qt 6 when configuring)"
}

configure_build() {
    header "Configuring (${BUILD_DIR})"
    local prefix_args=()
    if [ -n "${QT_ROOT_DIR:-}" ]; then
        prefix_args=("-DCMAKE_PREFIX_PATH=${QT_ROOT_DIR}")
    fi
    cmake -S . -B "${BUILD_DIR}" \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_INSTALL_PREFIX=/usr \
        -DNUMBER_THEORY_ALGORITHMS=OFF \
        ${prefix_args[@]+"${prefix_args[@]}"}
}

build_application() {
    header "Building"
    cmake --build "${BUILD_DIR}" --parallel
}

run_tests() {
    header "Running tests"
    ctest --test-dir "${BUILD_DIR}" --output-on-failure
}

create_appdir() {
    header "Installing into ${APPDIR}"
    rm -rf "${APPDIR}"
    DESTDIR="${PWD}/${APPDIR}" cmake --install "${BUILD_DIR}"

    mkdir -p "${APPDIR}/usr/share/applications" "${APPDIR}/usr/share/icons/hicolor/scalable/apps"
    cat > "${APPDIR}/usr/share/applications/${PROJECT_NAME}.desktop" << EOF
[Desktop Entry]
Version=1.0
Name=Number Theory Explorer
Comment=Run number theory algorithms step by step
Exec=${PROJECT_NAME}
Icon=${PROJECT_NAME}
Terminal=false
Type=Application
Categories=Education;Science;Math;
EOF
    cat > "${APPDIR}/usr/share/icons/hicolor/scalable/apps/${PROJECT_NAME}.svg" << 'EOF'
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
  <rect width="256" height="256" rx="40" fill="#1e3a8a"/>
  <text x="128" y="178" font-family="serif" font-size="150" text-anchor="middle" fill="#ffffff">&#966;</text>
</svg>
EOF
}

bundle_qt() {
    # Returns 0 when the Qt runtime was bundled into the AppDir (and an AppImage was written).
    if ! command -v "${LINUXDEPLOY}" > /dev/null; then
        warn "linuxdeploy not found: the package will need the Qt 6 runtime installed (see README.md)."
        return 1
    fi
    header "Bundling Qt with linuxdeploy"
    # The Qt plugin scans these QML sources to find the QML modules the application imports.
    export QML_SOURCES_PATHS="${PWD}/resources/qml"
    local output_dir
    output_dir="$(cd "${DIST_DIR}" && pwd)"
    (
        cd "${output_dir}"
        "${LINUXDEPLOY}" --appdir AppDir --plugin qt --output appimage \
            --desktop-file "AppDir/usr/share/applications/${PROJECT_NAME}.desktop" \
            --icon-file "AppDir/usr/share/icons/hicolor/scalable/apps/${PROJECT_NAME}.svg"
    )
    info "AppImage written to ${DIST_DIR}"
    return 0
}

create_tarball() {
    local bundled="$1"
    header "Creating ${PACKAGE}.tar.gz"
    local staging="${DIST_DIR}/${PACKAGE}"
    rm -rf "${staging}"
    cp -a "${APPDIR}" "${staging}"

    cat > "${staging}/run.sh" << EOF
#!/usr/bin/env bash
# Starts Number Theory Explorer from this directory.
cd "\$(dirname "\$0")"
if [ -x ./AppRun ]; then
    exec ./AppRun "\$@"           # Qt bundled by linuxdeploy
fi
exec ./usr/bin/${PROJECT_NAME} "\$@"
EOF
    chmod +x "${staging}/run.sh"

    {
        echo "# Number Theory Explorer ${VERSION}"
        echo
        echo "A Qt 6 / QML desktop application that runs number theory algorithms (GCD, extended"
        echo "Euclid, modular inverse and exponentiation, primality, prime sieve, Euler's totient,"
        echo "linear recurrences by matrix power, cube-free test, divisor count, LCM sum) and shows"
        echo "the steps of each computation."
        echo
        echo "Start it with \`./run.sh\`."
        echo
        if [ "${bundled}" = yes ]; then
            echo "The Qt libraries and QML modules are included in this package."
        else
            echo "This package does not include Qt. On Ubuntu 24.04 install the runtime with:"
            echo
            echo "    sudo apt install libqt6quick6 libqt6concurrent6 qt6-qpa-plugins qml6-module-qtqml \\"
            echo "        qml6-module-qtqml-models qml6-module-qtqml-workerscript qml6-module-qtquick \\"
            echo "        qml6-module-qtquick-controls qml6-module-qtquick-templates qml6-module-qtquick-layouts \\"
            echo "        qml6-module-qtquick-window qml6-module-qtquick-dialogs qml6-module-qt-labs-folderlistmodel"
        fi
        echo
        echo "Licence: MIT (see the Math-Problems repository)."
    } > "${staging}/README.md"

    tar -czf "${DIST_DIR}/${PACKAGE}.tar.gz" -C "${DIST_DIR}" "${PACKAGE}"
    rm -rf "${staging}"
    info "Package written: ${DIST_DIR}/${PACKAGE}.tar.gz"
}

main() {
    header "Number Theory Explorer ${VERSION}: release build and packaging"
    check_prerequisites
    configure_build
    build_application
    run_tests
    mkdir -p "${DIST_DIR}"
    create_appdir
    if bundle_qt; then
        create_tarball yes
    else
        create_tarball no
    fi

    header "Done"
    for f in "${DIST_DIR}"/*; do
        [ "$(basename "$f")" = AppDir ] || printf '  %s\n' "$f"
    done
}

main "$@"
