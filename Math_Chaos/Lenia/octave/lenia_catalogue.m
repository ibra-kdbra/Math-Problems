function entries = lenia_catalogue(file)
% LENIA_CATALOGUE  The creatures of creatures.json as a cell array of structs.
%
%   entries = lenia_catalogue()        reads ../creatures.json
%   entries = lenia_catalogue(file)    reads another catalogue file
%
% Each entry has id, name, kind, rule, rows, cols, cells (base64) and speed. Needs jsondecode and
% matlab.net.base64decode (Octave 7 or later, MATLAB R2016b or later).
  if nargin < 1
    here = fileparts(mfilename('fullpath'));
    file = fullfile(here, '..', 'creatures.json');
  end
  data = jsondecode(fileread(file));
  if ~isfield(data, 'format') || ~strcmp(data.format, 'lenia-creatures/1')
    error('lenia_catalogue: %s is not a lenia-creatures/1 file', file);
  end
  entries = data.creatures;
  if ~iscell(entries)
    entries = num2cell(entries);
  end
end
