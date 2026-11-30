# Dear ImGui v1.92.9b (https://github.com/ocornut/imgui, tag v1.92.9b, commit
# f1cc2ae15e53a861a874c3034aae6798fde194ab), MIT licence: see LICENSE.txt.
# The files are unmodified; the GLFW and OpenGL 3 backends are copied from
# backends/ into this directory. The OpenGL 3 backend brings its own loader
# (imgui_impl_opengl3_loader.h), so no loader define is needed.
add_library(ImGui STATIC
    imgui.cpp
    imgui_demo.cpp
    imgui_draw.cpp
    imgui_tables.cpp
    imgui_widgets.cpp
    imgui_impl_glfw.cpp
    imgui_impl_opengl3.cpp
)
target_include_directories(ImGui SYSTEM PUBLIC ${CMAKE_CURRENT_SOURCE_DIR})
target_compile_features(ImGui PUBLIC cxx_std_11)
target_link_libraries(ImGui PUBLIC glfw PRIVATE ${CMAKE_DL_LIBS})
