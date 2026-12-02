# qmake project: builds the same SortingVisualization program as CMakeLists.txt (not the tests).
#
#   qmake6 && make        (Qt 6)
#   qmake  && make        (Qt 5.15, when qmake is the Qt 5 one)
QT += core gui widgets
CONFIG += c++17 warn_on
TARGET = SortingVisualization
TEMPLATE = app

INCLUDEPATH += src

HEADERS += \
    src/bar_canvas.hpp \
    src/sort_algorithms.hpp \
    src/sort_window.hpp \
    src/sort_worker.hpp

SOURCES += \
    src/bar_canvas.cpp \
    src/main.cpp \
    src/sort_window.cpp \
    src/sort_worker.cpp

# Plain "make install" puts the program in /usr/local/bin (or PREFIX/bin).
isEmpty(PREFIX): PREFIX = /usr/local
target.path = $$PREFIX/bin
INSTALLS += target
