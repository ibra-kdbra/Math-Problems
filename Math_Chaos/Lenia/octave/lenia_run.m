function [world, stats, names] = lenia_run(name, steps, side, show)
% LENIA_RUN  Simulate a creature from ../creatures.json with GNU Octave (7 or later) or MATLAB.
%
%   [world, stats, names] = lenia_run(name, steps, side, show)
%
%   name   creature id or name from creatures.json (default: the first entry)
%   steps  number of time steps (default 200)
%   side   the world is side x side cells and wraps round (default 128)
%   show   true to animate in a figure window with the statistics beside it (default false)
%
%   world  the final grid of cell values in [0, 1]
%   stats  one row of statistics every 5 steps (and at the last step); names holds the column names:
%          step, time, mass, growth, peak, area, density, growth_area, growth_density, row, col, speed,
%          heading, angular_speed, rotation, gyration, asymmetry, skewness, kurtosis (see lenia_stats)
%
% Each step computes the potential U = K * A by multiplying Fourier transforms (the kernel K is a
% ring of radius R normalised to sum 1), maps it through the growth function G, and moves every
% cell by dt * G(U), clipped to [0, 1]. Without output arguments the table of the main statistics
% and the kind of the pattern are printed.
%
% Example (from this directory):  octave-cli --eval "lenia_run('comet', 300, 128)"

  entries = lenia_catalogue();
  if nargin < 1 || isempty(name), name = entries{1}.id; end
  if nargin < 2 || isempty(steps), steps = 200; end
  if nargin < 3 || isempty(side), side = 128; end
  if nargin < 4 || isempty(show), show = false; end
  if ~(isscalar(steps) && steps >= 0 && steps == round(steps))
    error('lenia_run: steps must be a non-negative integer');
  end
  if ~(isscalar(side) && side >= 8 && side == round(side) && side <= 2048)
    error('lenia_run: side must be an integer from 8 to 2048');
  end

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
  pattern = lenia_pattern(entry);
  if 2 * rule.radius + 1 > side && ~strcmp(rule.kernel, 'life')
    error('lenia_run: radius %d needs a world of at least %d cells', rule.radius, 2 * rule.radius + 1);
  end

  % The world, with the pattern's middle at the world's middle (both 0-based: side/2, rows/2).
  world = zeros(side);
  top = floor(side / 2) - floor(entry.rows / 2);
  left = floor(side / 2) - floor(entry.cols / 2);
  world(mod(top + (0:entry.rows - 1), side) + 1, mod(left + (0:entry.cols - 1), side) + 1) = pattern;
  spectrum = lenia_kernel(rule, side);

  stats = zeros(0, 19);
  state = [];
  growth = lenia_growth(real(ifft2(fft2(world) .* spectrum)), rule);
  [row, names, state] = lenia_stats(world, growth, 0, 0, state);
  stats(end + 1, :) = row;
  if show
    fig = figure('name', ['Lenia: ' entry.name]);
  end
  for t = 1:steps
    growth = lenia_growth(real(ifft2(fft2(world) .* spectrum)), rule);
    world = min(max(world + rule.dt * growth, 0), 1);
    if mod(t, 5) == 0 || t == steps
      [row, ~, state] = lenia_stats(world, growth, t, t * rule.dt, state);
      stats(end + 1, :) = row;
      if show && ishghandle(fig)
        subplot(1, 2, 1); imagesc(world, [0 1]); axis image off; colormap(hot(256));
        title(sprintf('%s  step %d  mass %.2f', entry.name, t, row(3)));
        subplot(1, 2, 2); plot(stats(:, 2), stats(:, 3), 'LineWidth', 1.5); grid on;
        xlabel('time'); ylabel('mass');
        drawnow;
      end
    end
  end
  if nargout == 0
    fprintf('%6s %8s %10s %8s %8s %8s %9s\n', 'step', 'time', 'mass', 'row', 'column', 'speed', 'gyration');
    printed = stats(mod(stats(:, 1), 10) == 0 | stats(:, 1) == steps, :);
    fprintf('%6d %8.1f %10.4f %8.2f %8.2f %8.3f %9.3f\n', printed(:, [1 2 3 10 11 12 16]).');
    fprintf('pattern: %s\n', lenia_kind(stats, rule.radius, side));
    clear world stats names;
  end
end
