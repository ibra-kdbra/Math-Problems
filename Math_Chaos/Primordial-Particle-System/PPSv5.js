'use strict';

// Global variables
const pi=Math.PI, tau=2*pi;                          // Used extensively
const scope=PPSCore.scope, sign=PPSCore.sign;        // Shared helpers (pps-core.js)
var simulation, overlay, mediacontrols;              // HTML DOM elements
var canvas, context;                                 // Canvas elements
var cw=1000, ch=1000, cw2, ch2;                      // Canvas dimensions
var demo=0, demoactive=false;                        // Demo settings
var count, elapsed, time, run, paused=true;          // Simulation parameters
var species=new Array(), particle=new Array();       // Species and particle parameters
var number, density, distribution;                   // Experimental setup
var size, trails, framerate, strobe, tint, colours;  // Graphics settings
var rMax, shape;                                     // Used extensively
var lut=new Array();                                 // Colour look-up tables

// Species presets (thumbnail images are in thumbnails/)
const presets=[['Cell-like behaviour',180,17,13.4,50,600,8,0,10,0,15,1,90,1,'cell-like-behaviour.png'],
  ['Sprites',5,31,16.6,25,800,2,0,10,10,30,1,150,1,'sprites.png'],
  ['Donuts',-23,2,16.6,56,800,10,0,10,8,30,1,30,2,'donuts.png'],
  ['Goblins',114,-4,16.6,50,1000,8,0,10,8,30,1,-120,2,'goblins.png'],
  ['Puff balls',173,-8,20,50,1000,8,0,15,10,30,1,190,2,'puff-balls.png'],
  ['Lava lamp',22,-29,12.5,50,400,8,0,50,10,10,1,230,1,'lava-lamp.png'],
  ['Thick cell walls',174,15,20,53,1000,9,0,10,4,30,1,50,1,'thick-cell-walls.png'],
  ['Liquid crystal',-90,-90,33.3,25,1000,2,0,10,10,30,1,50,0,'liquid-crystal.png'],
  ['Gradual evolution',-20,-25,14.3,50,1000,8,0,10,4,30,1,130,1,'gradual-evolution.png'],
  ['Thermophiles',146,8,12.5,79,1000,20,0,6,4,30,1,230,2,'thermophiles.png'],
  ['Amoebas merging and evolving',117,-4,14.3,75,1000,18,0,6,4,30,1,90,1,'amoebas-merging-and-evolving.png'],
  ['Extreme density',35,-5,13.4,100,1000,32,0,6,6,30,1,-220,3,'extreme-density.png'],
  ['Nascent organelles',-70,5,13,50,1600,8,1,6,5,30,1,80,1,'nascent-organelles.png'],
  ['Shockwave',-177,3,27,56,1600,8,1,36,4,60,2,220,2,'shockwave.png'],
  ['Rainbow juice',-69,-1,20.5,50,2000,8,1,10,8,30,1,250,1,'rainbow-juice.png'],
  ['Cell nucleus',42,9,27.5,40,1500,5,1,8,5,30,1,-360,2,'cell-nucleus.png'],
  ['Exchanging particles',0,13,20,56,2000,10,0,12,10,30,1,-270,1,'exchanging-particles.png'],
  ['Silly string',139,-28,10,25,100,2,1,8,10,120,1,-160,3,'silly-string.png']];

  // Run simulation
function initialize() {
    // Setup HTML canvasses
    simulation=document.getElementById("simulation");
    canvas=document.getElementById("canvas");
    context=canvas.getContext("2d");
    overlay=document.getElementById("overlay");
    mediacontrols=document.getElementById("mediacontrols");
    
    // Check URL for settings
    // (?embed=1 only says that the page is shown inside another page; it is not a setting)
    let params=window.location.search.substring(1).split('&').filter(function(p) { return p!=='embed=1'; }).join('&');
    if (params!='') loadParameters(params);
    else loadParameters(demo);
  
    scaleCanvas();
    refresh();
  }

  
// Load parameters
function loadParameters(params) {
    // Settings come from the URL, so treat them strictly as numbers: a preset index, or a list of numbers
    let preset=Number(params);
    if (params!=='' && Number.isInteger(preset) && preset>=0 && preset<presets.length) {
      demo=preset, demoactive=true;
      params=presets[demo].slice(1,presets[demo].length-1);  
    } else {
      params=String(params).split(',').map(Number);
      if (params.length<13 || (params.length-9)%4!=0 || !params.every(Number.isFinite)) return loadParameters(0);  // Malformed: load the default preset
    }
    species=new Array();
    let len=params.length-9;
    for (let i=0; i<len/4; i++) species[i]=new Species(params[i*4],params[(i*4)+1],params[(i*4)+2],params[(i*4)+3]);                           // Species parameters
    number=params[len], density=params[len+1], distribution=params[len+2];                                                                     // Experimental setup
    size=params[len+3], trails=params[len+4], framerate=params[len+5], strobe=params[len+6], tint=params[len+7], colours=params[len+8];  // Graphics settings
    createParticles();                                                                                                                         // Generate particles
    showUI();                                                                                                                                  // Update user interface
  }
  
  function saveSettings() {
    if (demoactive) return;
    let params='?';
    for (let i=0; i<species.length; i++) params+=species[i].alpha+','+species[i].beta+','+species[i].gamma+','+species[i].radius+',';
    params+=number+','+density+','+distribution+','+size+','+trails+','+framerate+','+strobe+','+tint+','+colours;
    window.location.href=window.location.href.split('?')[0]+params;
  }
  
  // Set species parameters (or assign random values)
function Species(alpha, beta, gamma, radius) {
    if (alpha || beta || gamma || radius) {
      this.alpha=alpha;
      this.beta=beta;
      this.gamma=gamma;
      this.radius=radius;
    } else {
      this.alpha=Math.round((Math.random()*3600)-1800)/10;                       // -180.0° to +180.0°
      this.beta=Math.round((Math.random()*1800)-900)/10;                         // -90.0° to +90.0°
      this.gamma=Math.ceil(Math.random()*500)/10;                                // 0.1% to 50.0%
      this.radius=Math.ceil((Math.random()+Math.random()+Math.random())*33.33);  // 1 to 100 (centre-weighted)
    }
    // Pre-process values
    this.alphaRadians=(this.alpha/180)*pi;
    this.betaRadians=(this.beta/180)*pi;
    this.r=this.radius;
    this.v=this.r*this.gamma/100;
    this.s=this.r*size/100;
    this.s2=this.s*1.618;
    this.opacity=1;
  }
  
  function randomizeSpecies(i) {
    demoactive=false;
    species[i]=new Species();
    scaleRadii();
    showUI();
  }
  
  function removeSpecies(i) {
    if (species.length==1) return;
    species.splice(i, 1);
    scaleRadii();
    showUI();
  }
  
  function newSpecies() {
    demoactive=false;
    let i=species.length-1;
    species[i+1]=new Species(species[i].alpha,species[i].beta,species[i].gamma,species[i].radius);
    scaleRadii();
    showUI();
  }
  

// Generate particles
function createParticles() {
    particle=new Array(Math.max(number, 10000));
    for (let i=0; i<particle.length; i++) particle[i]=new Particle(i);
  }
  
  // Define particle parameters
  function Particle(i) {
    if (distribution==0) {
      // Uniform distribution
      this.x=Math.random()*cw;
      this.y=Math.random()*ch;
    } else if (distribution==1) {
      // Centre-weighted distribution
      let mx=Math.max(0,(cw-ch)/2), my=Math.max(0,(ch-cw)/2), min=Math.min(cw,ch);
      this.x=mx+((Math.random()+Math.random()+Math.random())/3)*min;
      this.y=my+((Math.random()+Math.random()+Math.random())/3)*min;
    } else if (distribution==2) {
      // Striped
      if (species.length==1) {
        this.x=(Math.random()*cw/2)+(cw/4);
        this.y=Math.random()*ch;
      } else {
        this.x=(Math.random()*cw/species.length)+((i%species.length)*cw/species.length);
        this.y=Math.random()*ch;
      }
    }
    this.phi=Math.random()*tau;      // Set random orientation (radians)
    this.phiSin=Math.sin(this.phi);  // Sine of phi
    this.phiCos=Math.cos(this.phi);  // Cosine of phi
    this.L=0;                        // Neighbours on left
    this.R=0;                        // Neighbours on right
    this.N=0;                        // Number of neighbours
  }
  
  // The user interface is generated dynamically using the following functions
  
  // Update user interface
  function showUI() {
    showSpeciesParameters();
    showExperimentalSetup();
    showGraphicsSettings();
    showPresets();
    addEventListeners();
  }
  
  // Show species parameters
  function showSpeciesParameters() {
    let speciesHTML='<hr><div class="collapsible collapsed"><h2>Species parameters</h2><p>Particle behavior is defined using 3 parameters: Alpha is the angle the particles turn at each step, Beta is the angle turned for each neighbour, ';
    if (species.length==1) speciesHTML+='and Gamma is the distance travelled at each step.</p></div>';
    else speciesHTML+='Gamma is the distance travelled at each step, and Radius is the size of the neighbourhood.</p></div>';
    for (let i=0; i<species.length; i++) {
      speciesHTML+=showSlider('Alpha <sub>(intrinsic turning angle)</sub>',species[i].alpha,'alpha'+i,-180,180,0.1,'degrees');
      speciesHTML+=showSlider('Beta <sub>(reactive turning angle)</sub>',species[i].beta,'beta'+i,-90,90,0.1,'degrees');
      speciesHTML+=showSlider('Gamma <sub>(step size)</sub>',species[i].gamma,'gamma'+i,0.1,50,0.1,'percent');
      if (species.length>1) speciesHTML+=showSlider('Radius',species[i].radius,'radius'+i,1,100,1);
      speciesHTML+='<p>Settings</p>'+showButtons(['Randomize','randomizeSpecies('+i+');','Remove species','removeSpecies('+i+');']);
    }
    speciesHTML+=showButtons(['Save to URL','saveSettings();','Add species','newSpecies();']);
    document.getElementById('speciesparameters').innerHTML=speciesHTML;
  }
  
  // Show experimental setup
  function showExperimentalSetup() {
    let experimentHTML='<hr><div class="collapsible collapsed"><h2>Experimental setup</h2><p>Here you can alter the total number of particles while maintaining overall particle density and/or alter the particle density to your liking, and the simultion will scale automatically.</p></div>';
    experimentHTML+=showSlider('Number of particles',number,'number',100,10000,100);
    experimentHTML+=showSlider('Average density',density,'density',1,100,1);
    experimentHTML+='<p>Redistribute</p>'+showButtons(['Random','refresh(0);','Centre','refresh(1);','Striped','refresh(2);']);
    document.getElementById('experimentalsetup').innerHTML=experimentHTML;
  }
          
  // Show graphics settings
  function showGraphicsSettings() {
    let graphicsHTML='<hr><div class="collapsible collapsed"><h2>Graphics settings</h2><p>Altering these settings will have no effect on particle behaviour, but may increase processor load.</p></div>';
    graphicsHTML+=showSlider('Particle size',size,'size',1,50,1,'percent');
    graphicsHTML+=showSlider('Particle trails',trails,'trails',0,10,1);
    graphicsHTML+=showSlider('Frame rate',framerate,'framerate',5,250,5,'fps');
    graphicsHTML+=showSlider('Strobe <sub>(show every nth frame)</sub>',strobe,'strobe',1,10,1);
    graphicsHTML+=showSlider('Tint',tint,'tint',-360,360,10);
    graphicsHTML+='<p>Colour scheme</p>'+showButtons(['Short scale','setColours(1);','Medium scale','setColours(2);','Long scale','setColours(3);']);
    graphicsHTML+=showButtons(['Auto scale','setColours(4);','Colour by species','setColours(5);','Monochrome','setColours(0);']);
    document.getElementById('graphicssettings').innerHTML=graphicsHTML;
  }
  
  // Returns formatted slider HTML
  function showSlider(label,value,id,min,max,step,units) {
    let sliderHTML='<p>'+label+'<span class="right';
    if (units) sliderHTML+=' '+units;
    sliderHTML+='">'+value+'</span></p><div class="slider"><button>&#9664;</button><input id="'+id+'" value="'+value+'" type="range" min="'+min+'" max="'+max+'" step="'+step+'" /><button>&#9654;</button></div>'
    return sliderHTML;
  }
  
  // Returns formatted buttons HTML
  function showButtons(params) {
    let buttonsHTML='<div class="buttons">';
    for (let i=0; i<params.length; i+=2) buttonsHTML+='<input type="button" value="'+params[i]+'" onClick="'+params[i+1]+'" />';
    buttonsHTML+='</div>';
    return buttonsHTML;
  }
  
  // Show presets
  function showPresets() {
    let presetsHTML='<h2>';
    if (demoactive) {
      document.getElementById("overlay").innerHTML=presets[demo][0];
      presetsHTML+=presets[demo][0]+'</h2>';
    } else presetsHTML+='Presets</h2>';
    for (let i=0; i<presets.length; i++) {
      presetsHTML+='<div class="preset';
      if ((demo==i) && (demoactive)) presetsHTML+=' active';
      presetsHTML+='" onClick="loadPreset('+i+')"><img src="thumbnails/'+presets[i][presets[i].length-1]+'" alt="" />'+presets[i][0]+'<br />';
      presetsHTML+='<sub>α'+presets[i][1]+'°&ensp;β'+presets[i][2]+'°&ensp;γ'+presets[i][3]+'%</sub></div>';
    }
    document.getElementById("presets").innerHTML=presetsHTML;
  }
  
  // Load preset parameters
  function loadPreset(i) {
    loadParameters(i);
    lut=new Array();
    scaleRadii();
    refresh();
  }
  
  // Add functionality to the user interface
  function addEventListeners() {
    window.addEventListener("scroll", function() { popOut(); });
    simulation.addEventListener('fullscreenchange', function() { simulation.classList.toggle("fullscreen"); });
    let collapsibles=document.getElementsByClassName("collapsible");
    for (let i=0; i<collapsibles.length; i++) {
      collapsibles[i].firstChild.addEventListener("click", function() {
        collapsibles[i].classList.toggle('collapsed'); });
    }
    let sliders=document.getElementsByClassName("slider");
    for (let i=0; i<sliders.length; i++) {
      let slider=sliders[i].childNodes[1];
      sliders[i].firstChild.addEventListener("click", function() {
        slider.value=parseFloat(slider.value)-parseFloat(slider.step);
        update(slider); });
      sliders[i].lastChild.addEventListener("click", function() { 
        slider.value=parseFloat(slider.value)+parseFloat(slider.step);
        update(slider); });
      slider.addEventListener("input", function() { update(slider) });
    }
  }
  
  // Pop out the simulation when it scrolls offscreen
  function popOut() {
    if ((document.documentElement.scrollTop>(document.getElementById("presets").offsetTop-document.getElementById("title").offsetHeight)) && (window.innerWidth>=686) && (window.innerWidth>=window.innerHeight)) {
      if (!simulation.classList.contains("popout")) { simulation.classList.add("popout"); scaleCanvas(); }
    } else {
      if (simulation.classList.contains("popout")) { simulation.classList.remove("popout"); scaleCanvas(); }
    }
  }
  
  // Show/hide overlay
  function toggleOverlay() {
    overlay.classList.toggle("visible");
    mediacontrols.classList.toggle("visible");
  }
  
  // Toggle full screen mode
  function toggleFullScreen() {
    if (((document.fullScreenElement && document.fullScreenElement !== null) || (!document.mozFullScreen && !document.webkitIsFullScreen)) && (window.screen.width>window.screen.height)) {
      if (simulation.requestFullscreen) simulation.requestFullscreen();
      else if (simulation.mozRequestFullScreen) simulation.mozRequestFullScreen();
      else if (simulation.webkitRequestFullscreen) simulation.webkitRequestFullscreen();
      else if (simulation.msRequestFullscreen) simulation.msRequestFullscreen();
      mediacontrols.lastElementChild.classList.add('is-fullscreen');
    } else {
      if (document.exitFullscreen) document.exitFullscreen();
      else if (document.mozCancelFullScreen) document.mozCancelFullScreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      else if (document.msExitFullscreen) document.msExitFullscreen();
      mediacontrols.lastElementChild.classList.remove('is-fullscreen');
    }
  }
  
  // Apply user settings
  function update(slider) {
    let val=parseFloat(slider.value);
    slider.parentNode.previousElementSibling.lastChild.innerHTML=val;
    if (slider.id.substr(0,5)=='alpha') {
      species[slider.id.substr(5,1)].alpha=val;
      species[slider.id.substr(5,1)].alphaRadians=(val/180)*pi;
      deactivate();
      lut[5]=new Array();
      if (paused) { countNeighbours(); drawParticles(); }
    } else if (slider.id.substr(0,4)=='beta') {
      species[slider.id.substr(4,1)].beta=val;
      species[slider.id.substr(4,1)].betaRadians=(val/180)*pi;
      deactivate();
    } else if (slider.id.substr(0,5)=='gamma') {
      species[slider.id.substr(5,1)].gamma=val;
      species[slider.id.substr(5,1)].gammaRadians=val/100;
      scaleRadii();
      deactivate();
    } else if (slider.id.substr(0,6)=='radius') {
      species[slider.id.substr(6,1)].radius=val;
      scaleRadii();
      deactivate();
    } else if (slider.id=='number') {
      number=val;
      scaleRadii();
    } else if (slider.id=='density') {
      density=val;
      scaleRadii();
      deactivate();
    } else if (slider.id=='size') {
      size=val;
      scaleRadii();    
    } else if (slider.id=='trails') {
      trails=val;
    } else if (slider.id=='framerate') {
      framerate=val;
    } else if (slider.id=='strobe') {
      strobe=val;
    } else if (slider.id=='tint') {
      tint=val;
      lut=new Array();
      if (paused) { 
        countNeighbours();
        drawParticles();
      }
    }
  }
  
  // Indicate that demo is no longer active
  function deactivate() {
    if (demoactive) {
      document.getElementsByClassName("active")[0].classList.remove("active");
      document.getElementById("presets").firstElementChild.innerHTML='Presets';
      overlay.innerHTML='';
      demoactive=false;
    }
  }
  
  // Scale canvas size in memory to size on screen
  function scaleCanvas() {
    let onscreenWidth=canvas.clientWidth*window.devicePixelRatio;
    let onscreenHeight=canvas.clientHeight*window.devicePixelRatio;
    let aspectRatio=Math.max(window.screen.width/window.screen.height, window.screen.height/window.screen.width);
    if ((Math.abs(cw-onscreenWidth)<1) && (Math.abs(ch-onscreenHeight)<1)) return;
    // Pause simulation and prepare to scale canvas
    let wasPlaying=false;
    if (!paused) { playPause(); wasPlaying=true; }
    // Scale canvas size
    canvas.width=onscreenWidth;
    canvas.height=canvas.width/aspectRatio;
    canvas.height=canvas.clientHeight*window.devicePixelRatio;
    // Scale particle positions and radii
    let scaleX=canvas.width/cw, scaleY=canvas.height/ch;
    for (let i=0; i<particle.length; i++) { particle[i].x*=scaleX; particle[i].y*=scaleY; }
    cw=canvas.width, cw2=cw/2, ch=canvas.height, ch2=ch/2;
    scaleRadii();
    if (wasPlaying) playPause();
  }
  
  // Convert unitless values to pixels based on particle density
  function scaleRadii() {
    let area=0;
    for (let i=0; i<species.length; i++) area+=(pi*species[i].radius*species[i].radius);  // Area covered by each particle
    area=(area*number)/(species.length*density);                                          // Total area required
    let scale=Math.sqrt(cw*ch/area);                                                      // Scaled to area available
    rMax=0;
    for (let i=0; i<species.length; i++) {
      species[i].r=species[i].radius*scale;                   // Radius in pixels
      species[i].r2=species[i].r*species[i].r;                // Radius squared
      species[i].v=species[i].r*species[i].gamma/100;         // Step size in pixels
      species[i].s=species[i].r*size/100;                     // Particle size (circles)
      species[i].s2=species[i].s*1.618;                       // Particle size (squares)
      species[i].opacity=Math.min(1, cw/(160*species[i].s));  // Bokeh effect for large particles
      rMax=Math.max(rMax, species[i].r);                      // Radius of largest species (minimum size of grid cells)
    }
    if ((rMax*size/100)>3) shape='circles'; else shape='squares';
    if (paused) { countNeighbours(); drawParticles(); }
  }
  
  // Restart simulation, reload current preset or load previous preset
  function back() {
    if (elapsed>2000) refresh(distribution);
    else if (demoactive==false) loadPreset(demo);
    else loadPreset(scope(demo-1, presets.length));
    playPause();
  }
  
  // Load next preset
  function next() {
    loadPreset(scope(demo+1, presets.length));
    playPause();
  }
  
  // Play/pause simulation
  function playPause() {
    if (paused) {
      // Play simulation
      paused=false;
      time=new Date().getTime();
      step();
    } else {
      // Pause simulation
      window.clearTimeout(run);
      paused=true;
      elapsed+=(new Date().getTime()-time);

    }
    toggleOverlay();
  }
  
  // Embedded in another page (?embed=1): the host says when the simulation is out of sight with
  // { type: 'docs-demo', visible }; it is paused meanwhile, and continues if the visitor had not paused it.
  var pausedByHost=false;
  window.addEventListener('message', function(event) {
    const data=event.data;
    if ((event.origin!==window.location.origin && event.origin!=='null') || !data || data.type!=='docs-demo') return;
    if (data.visible===false) {
      if (!paused) { playPause(); pausedByHost=true; }
    } else if (pausedByHost) {
      pausedByHost=false;
      if (paused) playPause();
    }
  });

  // Begin new simulation
  function refresh(rd) {
    if (!paused) playPause();
    if (rd!==undefined) distribution=rd;
    createParticles();
    context.fillStyle='#000';
    context.fillRect(0, 0, cw, ch);
    count=0, elapsed=0;
    playPause();
  }
  
  // Advance simulation by one step (this function is called multiple times per second)
  function step() {
    let ms=new Date().getTime();
    count++;
    moveParticles();
    countNeighbours();
    if (count%strobe==0) drawParticles();
    ms=(1000/framerate)+ms-new Date().getTime();
    if (!paused) run=setTimeout(step, ms);
  }
  
  // Count neighbours (L, R and N values) for each particle; grid cells are at least rMax wide
  function countNeighbours() {
    PPSCore.countNeighbours(particle, number, cw, ch, rMax, species.map(sp => sp.r2));
  }
  
  // Advance particles by one step: turn by deltaphi = alpha + beta × N × sign(R - L), then move
  // forward v along the new heading, wrapping the screen edges Pac-Man style
  function moveParticles() {
    for (let i=0; i<number; i++) {
      let ps=species[i%species.length];
      PPSCore.turnAndMove(particle[i], ps.alphaRadians, ps.betaRadians, ps.v, cw, ch);
    }
  }
  
  // Draw particles on canvas
  function drawParticles() {
    // Clear canvas (or leave trails)
    if (trails==0) context.fillStyle='#000';
    else context.fillStyle='rgba(0,0,0,'+(1-(trails/11))+')';
    context.fillRect(0, 0, cw, ch);
    
    // Group particles by species and number of neighbours
    let group=new Array();
    for (let i=0; i<species.length; i++) {
      group[i]=new Array();
      for (let j=i; j<number; j+=species.length) {
        if (group[i][particle[j].N]===undefined) group[i][particle[j].N]=new Array();
        group[i][particle[j].N].push(j);
      }
    }
    
    // Draw particle groups
    for (let i=0; i<species.length; i++) {
      for (let j=0; j<group[i].length; j++) {
        if (group[i][j]!==undefined) {
          context.beginPath();
          for (let k=0; k<group[i][j].length; k++) {
            let ip=particle[group[i][j][k]];
            if (shape=='circles') {
              // Draw a circle
              context.moveTo(ip.x, ip.y);
              context.arc(ip.x, ip.y, species[i].s, 0, tau);
            } else {
              // Draw a small square
              context.rect(ip.x-species[i].s, ip.y-species[i].s, species[i].s2, species[i].s2);
            }
          }
          context.fillStyle='hsla('+hsl(i,j)+','+species[i].opacity+')';
          context.fill();
        }
      }
    }
  }
  
  // Select hue, saturation and lightness based on colour scheme, species and number of neighbours
  function hsl(ps,pn) {
    if (lut[colours]===undefined) lut[colours]=new Array();
    if (lut[colours][ps]===undefined) lut[colours][ps]=new Array();
    if (lut[colours][ps][pn]===undefined) {
      // Build look-up tables
      if (tint==null) tint=90;
      let st=sign(tint);
      if (st==0) st=1;
      if (colours==0) lut[colours][ps][pn]=tint+',80%,80%';                     // 0: Monochrome
      else if (colours==1) lut[colours][ps][pn]=(pn*7.2*st)+tint+',100%,50%';   // 1: Short scale (wraps at N=50, N=100...)
      else if (colours==2) lut[colours][ps][pn]=(pn*3.6*st)+tint+',100%,50%';   // 2: Medium scale (wraps at N=100, N=200...)
      else if (colours==3) lut[colours][ps][pn]=(pn*1.8*st)+tint+',100%,50%';   // 3: Long scale (wraps at N=200, N=400...)
      else if (colours==4) lut[colours][ps][pn]=(pn*1.8)+tint+',100%,50%';      // 4: Auto scale
      else if (colours==5) lut[colours][ps][pn]=species[ps].alpha+',100%,50%';  // 5: Colour by species
    }
    return lut[colours][ps][pn];
  }
  
  // Set colour scheme
  function setColours(scheme) {
    colours=scheme;
    if (paused) drawParticles();
  }
  
  