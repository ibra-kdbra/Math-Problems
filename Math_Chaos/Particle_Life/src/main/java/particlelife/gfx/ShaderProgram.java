package particlelife.gfx;

import java.util.HashMap;
import java.util.Map;

import static org.lwjgl.opengl.GL33C.*;

/** A linked GLSL program built from a vertex and a fragment shader in the resources. */
public final class ShaderProgram implements AutoCloseable {

    private final int id;
    private final Map<String, Integer> locations = new HashMap<>();

    private ShaderProgram(int id) {
        this.id = id;
    }

    /** Compiles and links shaders/{name}.vert and shaders/{name}.frag. */
    public static ShaderProgram load(String name) {
        int vs = compile(GL_VERTEX_SHADER, "shaders/" + name + ".vert");
        int fs = compile(GL_FRAGMENT_SHADER, "shaders/" + name + ".frag");
        int program = glCreateProgram();
        glAttachShader(program, vs);
        glAttachShader(program, fs);
        glLinkProgram(program);
        glDeleteShader(vs);
        glDeleteShader(fs);
        if (glGetProgrami(program, GL_LINK_STATUS) != GL_TRUE) {
            String log = glGetProgramInfoLog(program);
            glDeleteProgram(program);
            throw new IllegalStateException("linking shader program '" + name + "' failed:\n" + log);
        }
        return new ShaderProgram(program);
    }

    private static int compile(int kind, String path) {
        int shader = glCreateShader(kind);
        glShaderSource(shader, Assets.text(path));
        glCompileShader(shader);
        if (glGetShaderi(shader, GL_COMPILE_STATUS) != GL_TRUE) {
            String log = glGetShaderInfoLog(shader);
            glDeleteShader(shader);
            throw new IllegalStateException("compiling " + path + " failed:\n" + log);
        }
        return shader;
    }

    public void use() {
        glUseProgram(id);
    }

    private int location(String uniform) {
        return locations.computeIfAbsent(uniform, u -> glGetUniformLocation(id, u));
    }

    public void set(String uniform, int value) {
        glUniform1i(location(uniform), value);
    }

    public void set(String uniform, float value) {
        glUniform1f(location(uniform), value);
    }

    public void set(String uniform, float a, float b) {
        glUniform2f(location(uniform), a, b);
    }

    public void set(String uniform, float a, float b, float c, float d) {
        glUniform4f(location(uniform), a, b, c, d);
    }

    /** Sets a vec3 array uniform from consecutive triples. */
    public void setVec3Array(String uniform, float[] triples) {
        glUniform3fv(location(uniform), triples);
    }

    @Override
    public void close() {
        glDeleteProgram(id);
    }
}
