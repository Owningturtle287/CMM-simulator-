const point = ['point'];
const axial = ['line', 'plane', 'circle', 'cylinder', 'cone'];
const round = ['circle', 'cylinder', 'cone', 'sphere', 'ellipse'];
const direction = ['line', 'plane', 'cylinder', 'cone'];
const centers = ['point', 'circle', 'cylinder', 'cone', 'sphere', 'ellipse', 'slot', 'rectangle'];
const revolutions = ['circle', 'cylinder', 'cone'];
const curves = ['curve'];
const elliptical = ['ellipse'];
const flat = ['plane'];
const line = ['line'];
const angular = { unit: '°' };
const datum = { datums: 1, datumTypes: direction, requiredDatums: 1 };
const runout = { ...datum, datums: 2, datumTypes: revolutions.concat('line') };
const limited = (unavailable) => ({ unavailable });
const curve = 'Capture a measured curve before evaluating this characteristic. Curve scanning is pending.';
const ellipse = 'This characteristic needs a measured ellipse. Ellipse fitting is pending.';
const slots = 'This characteristic needs a fitted slot or rectangle.';
const nominalProfile = 'This evaluation requires a nominal CAD profile and corresponding probed points.';
const symmetry = 'This evaluation needs a constructed symmetry feature and its source surfaces.';
const rows = (items) => items.map(([id, name, first, options]) => ({ id, name, first, ...options }));

export const sizeGroups = Object.fromEntries(Object.entries({
  Standards: [
    ['x', 'X', centers.concat('plane', 'line')],
    ['y', 'Y', centers.concat('plane', 'line')],
    ['z', 'Z', centers.concat('plane', 'line')],
    ['diameter', 'Diameter', round],
    ['radius', 'Radius', round],
    ['radius-profile', 'Radius Measurement', revolutions, { statistic: 'radius', sector: true }],
    ['two-diameter', '2 Point Diameter', ['circle', 'cylinder'], { statistic: 'size', help: 'Use opposite contacts at the same height. The result shows the minimum and maximum sampled diameters.' }],
    ['two-distance', 'Two-Point Distance', ['symmetry-plane', 'point'], { second: point, secondOptional: true, statistic: 'size', help: 'Select two individual touches. Symmetry-plane evaluation needs paired surface scans.' }],
    ['perp-length', 'PerpLength', null, { second: direction }],
    ['polar-radius', 'Polar Position Radius', centers],
    ['polar-angle', 'Polar Position Angle', centers, angular],
    ['polar-height', 'Polar Position Height', centers],
  ],
  Angle: [
    ['projection-one', 'Projection Angle One', axial, angular],
    ['projection-two', 'Projection Angle Two', axial, angular],
    ['cone-angle', 'Cone Angle', ['cone'], angular],
    ['half-cone-angle', 'Half Cone Angle', ['cone'], angular],
    ['inclination', 'Inclination Angle', axial, angular],
    ['rotation', 'Rotation Angle', axial, angular],
    ['feature-angle', 'Feature Angle', axial, { ...angular, second: axial, secondOptional: true }],
  ],
  Distance: [
    ['polar-2d', '2D Polar Distance', centers, { second: centers, axis: true }],
    ['polar-3d', '3D Polar Distance', centers, { second: centers }],
    ['cartesian', 'Cartesian Distance', null, { second: null, axis: true, datums: 2, datumTypes: axial, constrained: true, help: 'Automatic uses the second feature to set the measuring direction. Optional datums constrain the direction.' }],
    ['symmetry-distance', 'Distance Symmetry Point', ['symmetry-point'], limited(symmetry)],
    ['space-point', 'Space Point Distance', point, { position: true, help: 'Deviation from the nominal point along the measured point vector.' }],
    ['simple', 'Simple Distance', centers, { second: centers, secondOptional: true, axis: true, help: 'Select two centers, or leave Feature 2 blank to measure from the alignment origin.' }],
    ['caliper', 'Caliper Distance', null, { second: null, axis: true, caliper: true, help: 'Projects sampled points along the selected axis. Choose which extent to use for each feature.' }],
    ['polar-caliper', 'Polar Caliper Distance', null, { second: null, axis: true, caliper: true, help: 'Compares sampled radial extents about the selected alignment axis.' }],
  ],
  'Curve Dimensions': [
    ['curve-slope', 'Curve Slope', curves, { sector: true, ...limited(curve) }],
    ['curve-stroke', 'Curve Stroke', curves, { axis: true, ...limited(curve) }],
    ['curve-distance', 'Curve Distance', curves, { second: curves, ...limited(curve) }],
    ['curve-expansion', 'Curve Expansion', curves, { axis: true, ...limited(curve) }],
    ['curve-length', 'Curve Length', curves, limited(curve)],
    ['surface-area', 'Surface Area', curves, { unit: 'in²', ...limited('Surface area needs a closed, planar measured curve.') }],
  ],
  More: [
    ['focus-1', 'Focal Point 1', elliptical, { component: true, ...limited(ellipse) }],
    ['focus-2', 'Focal Point 2', elliptical, { component: true, ...limited(ellipse) }],
    ['diameter-two', 'Diameter Two', elliptical, limited(ellipse)],
    ['radius-two', 'Radius Two', elliptical, limited(ellipse)],
    ['slot-length', 'Slot Length', ['slot', 'rectangle'], limited(slots)],
    ['slot-width', 'Slot Width', ['slot', 'rectangle'], limited(slots)],
    ['circular-pitch', 'Circular Pitch', centers, { unit: '°', pattern: true, axis: true }],
    ['linear-pitch', 'Linear Pitch', centers, { pattern: true, axis: true }],
    ['minimum', 'Minimum Result', [], { results: true }],
    ['maximum', 'Maximum Result', [], { results: true }],
    ['average', 'Average', [], { results: true }],
    ['result', 'Result Element', [], { resultInput: true }],
    ['special-program', 'Special Program', [], limited('Special Program requires an external integration.')],
    ['pipe', 'Pipe Evaluation', ['tube'], limited('Pipe Evaluation requires measured tube centerline and section data.')],
  ],
}).map(([group, items]) => [group, rows(items)]));

export const classicGroups = Object.fromEntries(Object.entries({
  'Classic GD&T': [
    ['roundness', 'Roundness', ['circle']],
    ['roundness-angle', 'Roundness Ang', ['circle'], { referenceAngle: true, help: 'Evaluates the worst sampled circular sector of the specified angle and overlap.' }],
    ['flatness', 'Flatness', flat],
    ['flatness-ref', 'Flatness Ref', flat, { referenceLength: true, referenceWidth: true, help: 'Evaluates the worst sampled rectangle at the given reference length and width.' }],
    ['straightness', 'Straightness', line],
    ['straightness-ref', 'Straightness Ref', line, { referenceLength: true }],
    ['cylindricity', 'Cylindricity', ['cylinder']],
    ['profile', 'Profile', null, { datums: 3, datumTypes: axial, ...limited(nominalProfile) }],
    ['line-profile', 'Line Profile', curves, { datums: 3, datumTypes: axial, ...limited(nominalProfile) }],
    ['line-profile-ref', 'Line Profile Ref', curves, { datums: 3, datumTypes: axial, referenceLength: true, ...limited(nominalProfile) }],
    ['position', 'Position', centers, { position: true, axis: true, help: 'Enter the basic location in the selected alignment. Automatic evaluates XY; choose a zone axis to change the projection.' }],
    ['concentricity', 'Concentricity', revolutions, { ...datum, datumTypes: revolutions }],
    ['coaxiality', 'Coaxiality', ['cylinder', 'cone'], { ...datum, datumTypes: revolutions }],
    ['perpendicularity', 'Perpendicularity', direction, datum],
    ['parallelism', 'Parallelism', direction, datum],
    ['symmetry', 'GDT Symmetry', ['symmetry-point', 'symmetry-plane'], { ...datum, ...limited(symmetry) }],
    ['angularity', 'Angularity', direction, { ...datum, basicAngle: true }],
  ],
  Runout: [
    ['radial', 'Radial Runout', ['circle', 'cylinder'], runout],
    ['total-radial', 'Total Radial Runout', ['cylinder'], runout],
    ['axial', 'Axial Runout', flat.concat('circle'), runout],
    ['total-axial', 'Total Axial Runout', flat, runout],
  ],
}).map(([group, items]) => [group, rows(items).map(spec => ({ ...spec, gdt: true }))]));

export const characteristicSpecs = Object.fromEntries(
  [...Object.values(sizeGroups), ...Object.values(classicGroups)].flat().map(spec => [spec.id, spec]),
);
