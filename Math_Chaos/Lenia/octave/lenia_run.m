function [world, stats] = lenia_run(name, steps, side, show)
% LENIA_RUN  Simulate a creature from ../creatures.json with GNU Octave (7 or later) or MATLAB.
%
%   [world, stats] = lenia_run(name, steps, side, show)
%
%   name   creature id from creatures.json (default: the first entry)
%   steps  number of time steps (default 200)
%   side   the world is side x side cells and wraps round (default 128)
%   show   true to animate in a figure window (default false)
%
%   world  the final grid of cell values in [0, 1]
%   stats  one row per 10 steps: [step, time, mass, centre row, centre column]
%
% Each step computes the potential U = K * A by multiplying Fourier transforms (the kernel K is a
% ring of radius R normalised to sum 1), maps it through the growth function G, and moves every
% cell by dt * G(U), clipped to [0, 1].
%
% Example (from this directory):  octave-cli --eval "lenia_run('comet', 300, 128)"

  here = fileparts(mfilename('fullpath'));
  catalogue = jsondecode(fileread(fullfile(here, '..', 'creatures.json')));
  entries = catalogue.creatures;
  if ~iscell(entries)
    entries = num2cell(entries);
  end
  if nargin < 1 || isempty(name)
    name = entries{1}.id;
  end
  if nargin < 2 || isempty(steps), steps = 200; end
  if nargin < 3 || isempty(side), side = 128; end
  if nargin < 4 || isempty(show), show = false; end

  entry = [];
  for k = 1:numel(entries)
    if strcmpi(entries{k}.id, name) || strcmpi(entries{k}.name, name)
      entry = entries{k};
    end
  end
  if isempty(entry)
    error('lenia_run: no creature named "%s"', name);
  end
  rule = entry.rule;

  % Cells: bytes in row-major order, value = byte / 255.
  bytes = double(matlab.net.base64decode(entry.cells));
  pattern = reshape(bytes, entry.cols, entry.rows).' / 255;

  % The world, with the pattern's middle at the world's middle (both 0-based: side/2, rows/2).
  world = zeros(side);
  top = floor(side / 2) - floor(entry.rows / 2);
  left = floor(side / 2) - floor(entry.cols / 2);
  world(mod(top + (0:entry.rows - 1), side) + 1, mod(left + (0:entry.cols - 1), side) + 1) = pattern;

  % Kernel on the torus, centred on cell (1, 1); its transform is real because K(d) = K(-d).
  offsets = [0:floor(side / 2), -ceil(side / 2) + 1:-1];
  [dx, dy] = meshgrid(offsets, offsets);
  r = sqrt(dx .^ 2 + dy .^ 2) / rule.radius;
  kernel = ring_kernel(r, rule.peaks(:).', rule.kernel);
  kernel = kernel / sum(kernel(:));
  spectrum = real(fft2(kernel));

  stats = zeros(0, 5);
  for t = 0:steps
    if t > 0
      potential = real(ifft2(fft2(world) .* spectrum));
      world = min(max(world + rule.dt * growth(potential, rule.mu, rule.sigma, rule.growth), 0), 1);
    end
    if mod(t, 10) == 0 || t == steps
      [row, col] = centre_of_mass(world);
      stats(end + 1, :) = [t, t * rule.dt, sum(world(:)), row, col];
      if show
        imagesc(world, [0 1]); axis image off; colormap(hot(256));
        title(sprintf('%s  step %d  mass %.2f', entry.name, t, sum(world(:))));
        drawnow;
      end
    end
  end
  if nargout == 0
    fprintf('%6s %8s %10s %8s %8s\n', 'step', 'time', 'mass', 'row', 'column');
    fprintf('%6d %8.1f %10.4f %8.2f %8.2f\n', stats.');
  end
end

function k = ring_kernel(r, peaks, shape)
  % One copy of the core per ring, rings of equal width, zero for r >= 1.
  rings = numel(peaks);
  index = min(floor(rings * r), rings - 1);
  local = rings * r - index;
  switch shape
    case 'polynomial'
      core = (4 * local .* (1 - local)) .^ 4;
    case 'exponential'
      inside = local > 0 & local < 1;
      core = zeros(size(local));
      core(inside) = exp(4 - 1 ./ (local(inside) .* (1 - local(inside))));
    case 'rectangle'
      core = double(local >= 0.25 & local <= 0.75);
    otherwise
      error('lenia_run: unknown kernel core %s', shape);
  end
  heights = zeros(size(r));
  inside = r < 1;
  heights(inside) = peaks(index(inside) + 1);
  k = heights .* core;
end

function g = growth(u, mu, sigma, shape)
  switch shape
    case 'polynomial'
      g = 2 * max(0, 1 - (u - mu) .^ 2 / (9 * sigma ^ 2)) .^ 4 - 1;
    case 'gaussian'
      g = 2 * exp(-(u - mu) .^ 2 / (2 * sigma ^ 2)) - 1;
    case 'rectangle'
      g = 2 * (abs(u - mu) <= sigma) - 1;
    otherwise
      error('lenia_run: unknown growth map %s', shape);
  end
end

function [row, col] = centre_of_mass(world)
  % Circular means (the world wraps round), as 0-based coordinates.
  n = size(world, 1);
  angles = 2 * pi * (0:n - 1) / n;
  row = mod(angle(sum(sum(world, 2).' .* exp(1i * angles))), 2 * pi) * n / (2 * pi);
  col = mod(angle(sum(sum(world, 1) .* exp(1i * angles))), 2 * pi) * n / (2 * pi);
end
