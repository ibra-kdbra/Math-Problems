#version 120
// PySpace ray marcher.  pyspace/compiler.py fills in the three @-markers below:
//   @OPTIONS   #defines from RenderOptions (names in upper case)
//   @UNIFORMS  one float uniform per live parameter
//   @SCENE     shapes.glsl, then float scene_distance(vec3) and vec3 scene_colour(vec3)

// @OPTIONS

uniform vec2 u_resolution;   // framebuffer size in pixels
uniform mat4 u_camera;       // camera to world: columns right, up, back, position
uniform mat4 u_prev_camera;  // the camera of the previous frame, for motion blur

// @UNIFORMS

const float PI = 3.14159265358979;

// @SCENE

// ------------------------------------------------------------ marching

float g_footprint_base;   // world size of a pixel at distance 0
float g_footprint_slope;  // growth of the pixel size per unit distance

// hit threshold at distance t: the larger of MIN_DISTANCE and DETAIL pixel footprints
float threshold(float t) {
    return max(MIN_DISTANCE, DETAIL * (g_footprint_base + g_footprint_slope * t));
}

// March from ro along the unit vector rd.  Returns the distance travelled; `hit` tells
// whether a surface was reached, `steps` how many steps it took and `closest` the smallest
// ratio estimate / distance seen (how near, as an angle, the ray passed to the surface).
float march(vec3 ro, vec3 rd, out bool hit, out float steps, out float closest) {
    float t = 0.0;
    hit = false;
    steps = 0.0;
    closest = 1e20;
    for (int i = 0; i < MAX_STEPS; ++i) {
        float d = scene_distance(ro + rd * t);
        if (d < threshold(t)) {
            hit = true;
            break;
        }
        if (GLOW > 0.0) closest = min(closest, d / max(t, 1e-3));
        t += d * STEP_SCALE;
        steps += 1.0;
        if (t > MAX_DISTANCE) break;
    }
    return t;
}

// normal from the gradient of the distance estimate, taken at the four corners of a tetrahedron
// (the same accuracy as central differences with six samples)
vec3 surface_normal(vec3 x, float h) {
    const vec2 k = vec2(1.0, -1.0);
    return normalize(k.xyy * scene_distance(x + k.xyy * h) + k.yyx * scene_distance(x + k.yyx * h) +
                     k.yxy * scene_distance(x + k.yxy * h) + k.xxx * scene_distance(x + k.xxx * h));
}

// Ambient occlusion from five distance samples along the normal: where the surface is nearer
// than the sample height, light is blocked. Returns 1 (open) to 0 (closed).
float contact_occlusion(vec3 x, vec3 n) {
    float occluded = 0.0;
    float weight = 1.0;
    for (int i = 1; i <= 5; ++i) {
        float h = CONTACT_RADIUS * float(i) / 5.0;
        occluded += (h - scene_distance(x + n * h)) * weight;
        weight *= 0.7;
    }
    return clamp(1.0 - CONTACT_SHADOWS * occluded / CONTACT_RADIUS, 0.0, 1.0);
}

// soft shadow: march towards the light, keeping the narrowest angular gap to the surface
float sunlight(vec3 x, vec3 l, float eps) {
    float lit = 1.0;
    float t = 4.0 * eps;
    for (int i = 0; i < MAX_STEPS; ++i) {
        float d = scene_distance(x + l * t);
        if (d < eps) return 0.0;
        lit = min(lit, SHADOWS * d / t);
        t += d * STEP_SCALE;
        if (t > MAX_DISTANCE) break;
    }
    return clamp(lit, 0.0, 1.0);
}

vec3 sky(vec3 rd) {
    vec3 c = mix(BACKGROUND, ZENITH, clamp(rd.y, 0.0, 1.0));
    c += LIGHT_COLOUR * SUN_STRENGTH * pow(max(dot(rd, normalize(LIGHT_DIRECTION)), 0.0), SUN_SHARPNESS);
    return c;
}

// colour seen along a ray, following up to REFLECTIONS mirror bounces
vec3 trace(vec3 ro, vec3 rd) {
    vec3 l = normalize(LIGHT_DIRECTION);
    vec3 result = vec3(0.0);
    vec3 weight = vec3(1.0);
    for (int bounce = 0; bounce <= REFLECTIONS; ++bounce) {
        bool hit;
        float steps, closest;
        float t = march(ro, rd, hit, steps, closest);
        if (!hit) {
            vec3 background = sky(rd);
            if (GLOW > 0.0) background += GLOW_COLOUR * GLOW * exp(-closest / GLOW_WIDTH);
            result += weight * background;
            break;
        }
        vec3 x = ro + rd * t;
        float eps = threshold(t);
        vec3 n = surface_normal(x, eps);
        if (dot(n, rd) > 0.0) n = -n;   // inside a thin sheet: face the viewer
        vec3 albedo = clamp(scene_colour(x), 0.0, 1.0);

        vec3 occluded = mix(vec3(1.0), OCCLUSION_COLOUR, 1.0 - exp(-OCCLUSION * steps));
        float lambert = DIFFUSE != 0 ? max(dot(n, l), 0.0) : 0.0;
        float shade = 1.0;
        if (SHADOWS > 0.0 && lambert > 0.0) shade = sunlight(x + n * 2.0 * eps, l, eps);
        vec3 h = normalize(l - rd);
        float highlight = lambert > 0.0 ? SPECULAR * pow(max(dot(n, h), 0.0), SHININESS) : 0.0;

        float openness = CONTACT_SHADOWS > 0.0 ? contact_occlusion(x, n) : 1.0;

        vec3 colour = albedo * (AMBIENT * openness + LIGHT_COLOUR * lambert * shade * mix(1.0, openness, 0.5)) * occluded
                    + LIGHT_COLOUR * highlight * shade;
        if (FOG > 0.0) colour = mix(sky(rd), colour, exp(-FOG * t));

        float keep = bounce < REFLECTIONS ? 1.0 - REFLECTIVITY : 1.0;
        result += weight * colour * keep;
        weight *= REFLECTIVITY;
        ro = x + n * 4.0 * eps;
        rd = reflect(rd, n);
    }
    return result;
}

// brightness curve applied to the exposed colour before clamping
vec3 tone_map(vec3 c) {
#if TONE_MAPPING == 1
    return c * (1.0 + c / 16.0) / (1.0 + c);                      // extended Reinhard, white point 4
#elif TONE_MAPPING == 2
    return (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14);  // Narkowicz's fit of the ACES curve
#else
    return c;
#endif
}

// ------------------------------------------------------------ camera

// low-discrepancy sequence (plastic-number R2) for the per-pixel sample pattern
vec2 r2_sequence(float i) {
    return fract(0.5 + i * vec2(0.7548776662, 0.5698402910));
}

// interleaved gradient noise, to decorrelate neighbouring pixels
float pixel_noise(vec2 px) {
    return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
}

// camera between the previous (a = 0) and the current (a = 1) frame
mat4 camera_at(float a) {
    if (a >= 1.0) return u_camera;
    mat4 m = u_prev_camera + (u_camera - u_prev_camera) * a;
    vec3 right = normalize(m[0].xyz);
    vec3 up = normalize(m[1].xyz - dot(m[1].xyz, right) * right);
    return mat4(vec4(right, 0.0), vec4(up, 0.0), vec4(cross(right, up), 0.0), m[3]);
}

// primary ray through the point `frag` of the framebuffer
void camera_ray(vec2 frag, mat4 cam, vec2 lens, out vec3 ro, out vec3 rd) {
    vec2 uv = (frag - 0.5 * u_resolution) / (0.5 * u_resolution.y);
#if PROJECTION == 1
    ro = (cam * vec4(uv * 0.5 * ORTHO_HEIGHT, 0.0, 1.0)).xyz;
    rd = -cam[2].xyz;
#elif PROJECTION == 2
    // equirectangular panorama per eye: left eye in the top half, right eye below
    float half_height = 0.5 * u_resolution.y;
    bool left = frag.y >= half_height;
    float v = (left ? frag.y - half_height : frag.y) / half_height;
    float longitude = (frag.x / u_resolution.x - 0.5) * 2.0 * PI;
    float latitude = (v - 0.5) * PI;
    vec3 dir = vec3(sin(longitude) * cos(latitude), sin(latitude), -cos(longitude) * cos(latitude));
    vec3 eye = vec3(cos(longitude), 0.0, sin(longitude)) * (left ? -0.5 : 0.5) * EYE_SEPARATION;
    ro = (cam * vec4(eye, 1.0)).xyz;
    rd = normalize((cam * vec4(dir, 0.0)).xyz);
#else
    ro = cam[3].xyz;
    rd = normalize((cam * vec4(uv * tan(radians(FIELD_OF_VIEW) * 0.5), -1.0, 0.0)).xyz);
    if (APERTURE > 0.0) {
        // thin lens: every ray through the lens meets at the focal plane
        vec3 focus = ro + rd * (FOCUS_DISTANCE / dot(rd, -cam[2].xyz));
        float angle = 2.0 * PI * lens.x;
        vec2 disc = sqrt(lens.y) * vec2(cos(angle), sin(angle)) * APERTURE;
        ro += cam[0].xyz * disc.x + cam[1].xyz * disc.y;
        rd = normalize(focus - ro);
    }
#endif
}

void main() {
#if PROJECTION == 1
    g_footprint_base = ORTHO_HEIGHT / u_resolution.y;
    g_footprint_slope = 0.0;
#elif PROJECTION == 2
    g_footprint_base = 0.0;
    g_footprint_slope = 2.0 * PI / u_resolution.y;
#else
    g_footprint_base = 0.0;
    g_footprint_slope = 2.0 * tan(radians(FIELD_OF_VIEW) * 0.5) / u_resolution.y;
#endif
    float shift = pixel_noise(gl_FragCoord.xy);
    vec3 total = vec3(0.0);
    for (int s = 0; s < SAMPLES * SAMPLES; ++s) {
        // a regular grid inside the pixel for anti-aliasing ...
        vec2 cell = vec2(mod(float(s), float(SAMPLES)), floor(float(s) / float(SAMPLES)));
        vec2 frag = gl_FragCoord.xy - 0.5 + (cell + 0.5) / float(SAMPLES);
        // ... and well spread random numbers for the lens and the shutter
        vec2 lens = fract(r2_sequence(float(s)) + shift);
        float shutter = fract(float(s) * 0.6180339887 + shift);
        mat4 cam = MOTION_BLUR > 0.0 ? camera_at(1.0 - MOTION_BLUR * shutter) : u_camera;
        vec3 ro, rd;
        camera_ray(frag, cam, lens, ro, rd);
        total += trace(ro, rd);
    }
    vec3 colour = clamp(tone_map(total / float(SAMPLES * SAMPLES) * EXPOSURE), 0.0, 1.0);
    colour = pow(colour, vec3(1.0 / GAMMA));
    vec2 centred = gl_FragCoord.xy / u_resolution - 0.5;
    colour *= 1.0 - VIGNETTE * dot(centred, centred) * 2.0;
    gl_FragColor = vec4(colour, 1.0);
}
