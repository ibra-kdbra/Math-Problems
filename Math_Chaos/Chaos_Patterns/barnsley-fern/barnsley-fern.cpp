// The ppm file will be over 450 MB, but it's amazing 
// Include the header files for file operations, rounding and rand()
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <vector>

// The fern attractor lies in [-2.1820, 2.6558] x [0, 9.9983]. One scale for both axes keeps its
// proportions (width / height ~ 0.48) and leaves no empty columns.
const double scale = 1000;  // pixels per unit
const int height = 10000;   // ceil(9.9983 * scale)
const int width = 4839;     // ceil((2.6558 + 2.1820) * scale) + 1
bool graph[height][width] = { 0 }; // Initialize 2D array to represent the image, initially set all values to 0

// Define a structure for storing points
struct point {
    double x; // X-coordinate of the point
    double y; // Y-coordinate of the point

    // Constructor to initialize a point with specific values
    point(double x, double y) {
        this->x = x;
        this->y = y;
    }

    // Default constructor to initialize a point to (0, 0)
    point() {
        this->x = 0;
        this->y = 0;
    }
};

// Function to plot a point on the image
void plot(const point& p) {
    // Convert coordinates to integer indices within the image array
    int x = (int) std::lround((p.x + 2.1820) * scale);      // shift the left edge to column 0
    int y = height - 1 - (int) std::lround(p.y * scale);    // row 0 is the top of the image

    // Check if the calculated coordinates are within the image bounds
    if (x >= 0 && x < width && y >= 0 && y < height) {
        // Mark the pixel at the calculated coordinates as part of the fern
        graph[y][x] = 1;
    }
}

// Define four functions f1, f2, f3, and f4 for the Barnsley fern
point f1(const point& p) {
    point res;
    res.x = 0;
    res.y = 0.16 * p.y; // Apply transformation for f1
    return res;
}

point f2(const point& p) {
    point res;
    res.x = (0.85 * p.x) + (0.04 * p.y);
    res.y = (-0.04 * p.x) + (0.85 * p.y) + 1.6; // Apply transformation for f2
    return res;
}

point f3(const point& p) {
    point res;
    res.x = (0.2 * p.x) - (0.26 * p.y);
    res.y = (0.23 * p.x) + (0.22 * p.y) + 1.6; // Apply transformation for f3
    return res;
}

point f4(const point& p) {
    point res;
    res.x = (-0.15 * p.x) + (0.28 * p.y);
    res.y = (0.26 * p.x) + (0.24 * p.y) + 0.44; // Apply transformation for f4
    return res;
}

int main() {
    // Initialize a starting point
    point a;

    // Set the starting point as part of the fern
    plot(a);

    // Iterate 500 million times to generate the fern
    for (unsigned long i = 0; i < 500000000; i++) {
        // Generate a random integer from 0 to 99
        int p = rand() % 100;

        // Choose a map with Barnsley's probabilities: f1 1 %, f2 85 %, f3 7 %, f4 7 %
        if (p < 1) {
            a = f1(a); // stem
        } else if (p < 86) {
            a = f2(a); // successively smaller leaflets
        } else if (p < 93) {
            a = f3(a); // largest left-hand leaflet
        } else {
            a = f4(a); // largest right-hand leaflet
        }

        // Plot the updated point on the image
        
        plot(a);
    }

    // Write a binary PPM (P6): dark green fern on black, one buffered row at a time
    std::ofstream img("fern.ppm", std::ios::binary);
    img << "P6\n" << width << ' ' << height << "\n255\n";
    std::vector<unsigned char> row(3 * width);
    for (int i = 0; i < height; i++) {
        for (int j = 0; j < width; j++) {
            row[3 * j] = 0;
            row[3 * j + 1] = graph[i][j] ? 153 : 0;
            row[3 * j + 2] = graph[i][j] ? 76 : 0;
        }
        img.write((const char*) row.data(), (std::streamsize) row.size());
    }

    // Close the file
    img.close();

    return 0;
}
