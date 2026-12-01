function lenia_gui(name, options)
% LENIA_GUI  An interactive Lenia window for GNU Octave (with a graphics toolkit) or MATLAB.
%
%   lenia_gui()                 starts with the first creature of ../creatures.json
%   lenia_gui('comet')          starts with another creature
%   lenia_gui(name, options)    options is a struct: side (world size, default 128), frames (stop after
%                               this many frames, for scripted use), screenshot (PNG file written at
%                               the end)
%
% The window shows the world, the mass over time and the speed. Buttons: play / pause, step, reset the
% creature, random soup, clear. The menu picks a creature (its own rule is loaded); the sliders change
% mu, sigma and the time step while the world runs. Closing the window ends the program.
  if nargin < 1 || isempty(name), name = ''; end
  if nargin < 2, options = struct(); end
  side = getfield_default(options, 'side', 128);
  frames = getfield_default(options, 'frames', Inf);
  shot = getfield_default(options, 'screenshot', '');
  entries = lenia_catalogue();
  ids = cellfun(@(e) e.id, entries, 'UniformOutput', false);
  current = 1;
  if ~isempty(name)
    hit = find(strcmpi(ids, name) | cellfun(@(e) strcmpi(e.name, name), entries));
    if isempty(hit), error('lenia_gui: no creature named "%s"', name); end
    current = hit(1);
  end

  s = struct('running', true, 'world', [], 'rule', [], 'spectrum', [], 'step', 0, 'stats', zeros(0, 19), 'state', []);
  fig = figure('name', 'Lenia', 'NumberTitle', 'off', 'position', [100 100 900 600]);
  axWorld = axes('parent', fig, 'position', [0.03 0.2 0.5 0.75]);
  axMass = axes('parent', fig, 'position', [0.6 0.62 0.37 0.3]);
  axSpeed = axes('parent', fig, 'position', [0.6 0.2 0.37 0.3]);
  popup = uicontrol(fig, 'style', 'popupmenu', 'string', ids, 'value', current, 'units', 'normalized', ...
                    'position', [0.03 0.06 0.14 0.05], 'callback', @(h, e) load_creature(get(h, 'value')));
  uicontrol(fig, 'style', 'pushbutton', 'string', 'Pause', 'units', 'normalized', 'position', [0.19 0.06 0.08 0.05], ...
            'callback', @(h, e) toggle(h));
  uicontrol(fig, 'style', 'pushbutton', 'string', 'Step', 'units', 'normalized', 'position', [0.28 0.06 0.07 0.05], ...
            'callback', @(h, e) one_step());
  uicontrol(fig, 'style', 'pushbutton', 'string', 'Reset', 'units', 'normalized', 'position', [0.36 0.06 0.07 0.05], ...
            'callback', @(h, e) load_creature(get(popup, 'value')));
  uicontrol(fig, 'style', 'pushbutton', 'string', 'Soup', 'units', 'normalized', 'position', [0.44 0.06 0.07 0.05], ...
            'callback', @(h, e) soup());
  uicontrol(fig, 'style', 'pushbutton', 'string', 'Clear', 'units', 'normalized', 'position', [0.52 0.06 0.07 0.05], ...
            'callback', @(h, e) clear_world());
  sliders = struct();
  labels = {'mu', 'sigma', 'dt'};
  ranges = {[0.01 0.6], [0.001 0.15], [0.01 1]};
  for k = 1:3
    uicontrol(fig, 'style', 'text', 'string', labels{k}, 'units', 'normalized', 'position', [0.62 0.12 - 0.04 * (k - 1) 0.05 0.03]);
    sliders.(labels{k}) = uicontrol(fig, 'style', 'slider', 'min', ranges{k}(1), 'max', ranges{k}(2), 'units', 'normalized', ...
        'position', [0.68 0.12 - 0.04 * (k - 1) 0.28 0.03], 'callback', @(h, e) change_rule());
  end
  load_creature(current);

  count = 0;
  while ishghandle(fig) && count < frames
    if s.running
      advance(2);
    end
    count = count + 1;
    pause(0.01);
  end
  if ishghandle(fig) && ~isempty(shot)
    print(fig, shot, '-dpng', '-r80');
  end
  if ishghandle(fig) && isfinite(frames)
    close(fig);
  end

  function load_creature(k)
    current = k;
    entry = entries{k};
    s.rule = entry.rule;
    s.spectrum = lenia_kernel(s.rule, side);
    s.world = zeros(side);
    p = lenia_pattern(entry);
    top = floor(side / 2) - floor(entry.rows / 2);
    left = floor(side / 2) - floor(entry.cols / 2);
    s.world(mod(top + (0:entry.rows - 1), side) + 1, mod(left + (0:entry.cols - 1), side) + 1) = p;
    s.step = 0;
    s.stats = zeros(0, 19);
    s.state = [];
    set(sliders.mu, 'value', s.rule.mu);
    set(sliders.sigma, 'value', s.rule.sigma);
    set(sliders.dt, 'value', s.rule.dt);
    advance(0);
  end

  function change_rule()
    s.rule.mu = get(sliders.mu, 'value');
    s.rule.sigma = get(sliders.sigma, 'value');
    s.rule.dt = get(sliders.dt, 'value');
  end

  function toggle(h)
    s.running = ~s.running;
    set(h, 'string', ifelse(s.running, 'Pause', 'Play'));
  end

  function one_step()
    s.running = false;
    advance(1);
  end

  function soup()
    mask = hypot((1:side) - side / 2, ((1:side) - side / 2).') <= 1.5 * s.rule.radius;
    s.world = rand(side) .* (rand(side) < 0.5) .* mask;
    s.stats = zeros(0, 19);
    s.state = [];
  end

  function clear_world()
    s.world = zeros(side);
    s.stats = zeros(0, 19);
    s.state = [];
  end

  function advance(n)
    growth = lenia_growth(real(ifft2(fft2(s.world) .* s.spectrum)), s.rule);
    for i = 1:n
      s.world = min(max(s.world + s.rule.dt * growth, 0), 1);
      s.step = s.step + 1;
      growth = lenia_growth(real(ifft2(fft2(s.world) .* s.spectrum)), s.rule);
    end
    [row, ~, s.state] = lenia_stats(s.world, growth, s.step, s.step * s.rule.dt, s.state);
    s.stats(end + 1, :) = row;
    if ~ishghandle(fig), return; end
    imagesc(axWorld, s.world, [0 1]); axis(axWorld, 'image'); axis(axWorld, 'off'); colormap(axWorld, hot(256));
    title(axWorld, sprintf('%s   step %d   %s', entries{current}.name, s.step, lenia_kind(s.stats, s.rule.radius, side)));
    plot(axMass, s.stats(:, 2), s.stats(:, 3), 'LineWidth', 1.5); grid(axMass, 'on'); ylabel(axMass, 'mass');
    plot(axSpeed, s.stats(:, 2), s.stats(:, 12), 'LineWidth', 1.5); grid(axSpeed, 'on');
    ylabel(axSpeed, 'speed'); xlabel(axSpeed, 'time');
    drawnow;
  end
end

function v = getfield_default(options, key, default)
  if isfield(options, key), v = options.(key); else, v = default; end
end

function out = ifelse(condition, a, b)
  if condition, out = a; else, out = b; end
end
