#version 330 core
// Mode 0 fills with a colour (used to fade the trail image), mode 1 copies the trail image.

in vec2 vUv;

uniform int uMode;
uniform vec4 uColour;
uniform sampler2D uImage;

out vec4 fragColour;

void main() {
    if (uMode == 0) {
        fragColour = uColour;
    } else {
        fragColour = vec4(texture(uImage, vUv).rgb, 1.0);
    }
}
