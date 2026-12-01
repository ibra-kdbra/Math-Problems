function kind = lenia_kind(stats, radius, side)
% LENIA_KIND  A rough kind of the pattern from the rows of lenia_run's stats table.
%
%   kind = lenia_kind(stats, radius, side)   'empty', 'unknown' (too little history), 'glider',
%                                      'orbiter', 'rotator', 'oscillator' or 'stationary'
%
% Positions and angles are compared 5 time units apart: the pattern is a glider when its centre
% travels faster than 0.01 R per unit time and mostly in one direction, an orbiter when it travels
% as fast but circles, a rotator when its shape turns steadily, an oscillator when mass, size,
% peak or area vary by more than 1 %, and stationary otherwise.
  c = struct('time', 2, 'mass', 3, 'peak', 5, 'area', 6, 'row', 10, 'col', 11, 'rotation', 15, 'gyration', 16);
  if isempty(stats) || stats(end, c.mass) < 0.05 * radius ^ 2
    kind = 'empty';
    return;
  end
  time = stats(:, c.time);
  n = size(stats, 1);
  % Unwrapped path (the world is a torus of the given side) and turned angle.
  x = zeros(n, 1); y = zeros(n, 1); turned = zeros(n, 1);
  for k = 2:n
    dy = mod(stats(k, c.row) - stats(k - 1, c.row) + side / 2, side) - side / 2;
    dx = mod(stats(k, c.col) - stats(k - 1, c.col) + side / 2, side) - side / 2;
    x(k) = x(k - 1) + dx;
    y(k) = y(k - 1) + dy;
    turned(k) = turned(k - 1) + stats(k, c.rotation) * (time(k) - time(k - 1));
  end
  keep = n;
  for k = n - 1:-1:1
    if time(keep(end)) - time(k) >= 5
      keep(end + 1) = k;
    end
  end
  keep = fliplr(keep);
  if numel(keep) < 4
    kind = 'unknown';
    return;
  end
  path = sum(hypot(diff(x(keep)), diff(y(keep))));
  elapsed = time(keep(end)) - time(keep(1));
  speed = path / elapsed;
  if speed > 0.01 * radius
    net = hypot(x(keep(end)) - x(keep(1)), y(keep(end)) - y(keep(1))) / elapsed;
    if net > 0.5 * speed, kind = 'glider'; else, kind = 'orbiter'; end
    return;
  end
  total = turned(keep(end)) - turned(keep(1));
  steps = diff(turned(keep));
  if abs(total) > 15 && all(steps * total > 0)
    kind = 'rotator';
    return;
  end
  recent = stats(time >= time(end) - 25, :);
  varies = false;
  for column = [c.mass c.gyration c.peak c.area]
    top = max(recent(:, column));
    if (top - min(recent(:, column))) / max(top, 1e-9) > 0.01, varies = true; end
  end
  if varies, kind = 'oscillator'; else, kind = 'stationary'; end
end
