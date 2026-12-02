#version 330 core
// Full-screen passes. Mode 0 fills with a colour (fades the trail image), 1 copies an image,
// 2 extracts the bright parts of an image (for the halo), 3 blurs along uDirection, 4 adds the
// halo images to the picture.

in vec2 vUv;

uniform int uMode;
uniform vec4 uColour;
uniform sampler2D uImage;
uniform sampler2D uHalo1;
uniform sampler2D uHalo2;
uniform vec2 uDirection;   // blur step in texture coordinates
uniform float uStrength;

out vec4 fragColour;

void main() {
    if (uMode == 0) {
        fragColour = uColour;
    } else if (uMode == 1) {
        fragColour = vec4(texture(uImage, vUv).rgb, 1.0);
    } else if (uMode == 2) {
        vec3 c = texture(uImage, vUv).rgb;
        float brightness = max(c.r, max(c.g, c.b));
        float keep = smoothstep(0.35, 0.9, brightness);
        fragColour = vec4(c * keep, 1.0);
    } else if (uMode == 3) {
        // 9-tap Gaussian (sigma about 2 texels), using the bilinear trick for 5 fetches
        vec3 sum = texture(uImage, vUv).rgb * 0.2270270270;
        sum += texture(uImage, vUv + uDirection * 1.3846153846).rgb * 0.3162162162;
        sum += texture(uImage, vUv - uDirection * 1.3846153846).rgb * 0.3162162162;
        sum += texture(uImage, vUv + uDirection * 3.2307692308).rgb * 0.0702702703;
        sum += texture(uImage, vUv - uDirection * 3.2307692308).rgb * 0.0702702703;
        fragColour = vec4(sum, 1.0);
    } else {
        vec3 base = texture(uImage, vUv).rgb;
        vec3 halo = texture(uHalo1, vUv).rgb + texture(uHalo2, vUv).rgb;
        fragColour = vec4(base + uStrength * halo, 1.0);
    }
}
