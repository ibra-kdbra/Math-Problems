// I didnt include .ppm output file as filesize was very large
// Even uncompressed png file is around 300mb

#include <cstdlib>
#include <fstream>
#include <vector>
#define LIMIT 500000000

const int side = 10000;
bool graph[side][side] = { 0 };


struct point {
	int x;
	int y;

	point(int x, int y) {
		this->x = x;
		this->y = y;
	}
};

// Row 0 is the top of the image; points outside the canvas are ignored.
void plot(const point& p) {
	const int row = side - 1 - p.y;
	const int col = p.x;
	if (row < 0 || row >= side || col < 0 || col >= side)
		return;
	graph[row][col] = 1;
}

int main() {
	point a(0,650);
	point b(side - 1,650);
	point c(side / 2,9310);
	std::vector<point> p{a,b,c};
	point temp1 = p[rand() % 3];
	point temp2 = p[rand() % 3];

	plot(a);
	plot(b);
	plot(c);
	// image buffer
	for(unsigned long i = 0; i < LIMIT; i++) {
		temp2.x = (int)(temp2.x + temp1.x) / 2;
		temp2.y = (int)(temp2.y + temp1.y) / 2;
		plot(temp2);
		temp1 = p[rand() % 3];
	}	

	// binary PPM (P6), one buffered row at a time
	std::ofstream img ("gasket.ppm", std::ios::binary);
	img << "P6\n" << side << ' ' << side << "\n255\n";
	std::vector<unsigned char> row(3 * side);
	for(int i = 0; i < side; i++) {
		for(int j = 0; j < side; j++) {
			unsigned char* px = &row[3 * j];
			if(graph[i][j]) {
				// colour gradient across the image; 64-bit arithmetic avoids overflowing j * i * 255
				px[0] = (unsigned char)((long long)j * 255 / side);
				px[1] = (unsigned char)((long long)i * 255 / side);
				px[2] = (unsigned char)((long long)j * i * 255 / ((long long)side * side));
			} else {
				px[0] = px[1] = px[2] = 0;
			}
		}
		img.write((const char*)row.data(), (std::streamsize)row.size());
	}
}