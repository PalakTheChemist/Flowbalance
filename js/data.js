/* FlowBalance — static data: atomic weights, component library, unit types, spec kinds */
window.FB = window.FB || {};
(function (FB) {
  'use strict';

  FB.ATOMIC_WEIGHTS = {
    H: 1.008, He: 4.0026, Li: 6.94, Be: 9.0122, B: 10.81, C: 12.011, N: 14.007, O: 15.999,
    F: 18.998, Ne: 20.180, Na: 22.990, Mg: 24.305, Al: 26.982, Si: 28.085, P: 30.974, S: 32.06,
    Cl: 35.45, Ar: 39.948, K: 39.098, Ca: 40.078, Ti: 47.867, V: 50.942, Cr: 51.996, Mn: 54.938,
    Fe: 55.845, Co: 58.933, Ni: 58.693, Cu: 63.546, Zn: 65.38, Br: 79.904, Mo: 95.95, Ag: 107.87,
    Sn: 118.71, I: 126.90, Ba: 137.33, W: 183.84, Pt: 195.08, Au: 196.97, Hg: 200.59, Pb: 207.2, U: 238.03
  };

  // [id, name, formula]
  FB.COMPONENT_LIBRARY = [
    ['CH4', 'Methane', 'CH4'], ['C2H6', 'Ethane', 'C2H6'], ['C3H8', 'Propane', 'C3H8'],
    ['C4H10', 'n-Butane', 'C4H10'], ['C5H12', 'n-Pentane', 'C5H12'], ['C6H14', 'n-Hexane', 'C6H14'],
    ['C7H16', 'n-Heptane', 'C7H16'], ['C8H18', 'n-Octane', 'C8H18'], ['C2H4', 'Ethylene', 'C2H4'],
    ['C3H6', 'Propylene', 'C3H6'], ['C4H8', '1-Butene', 'C4H8'], ['C2H2', 'Acetylene', 'C2H2'],
    ['C6H6', 'Benzene', 'C6H6'], ['C7H8', 'Toluene', 'C7H8'], ['C8H10', 'Xylene', 'C8H10'],
    ['C6H12', 'Cyclohexane', 'C6H12'], ['C8H8', 'Styrene', 'C8H8'],
    ['CH3OH', 'Methanol', 'CH4O'], ['C2H5OH', 'Ethanol', 'C2H6O'], ['C3H7OH', 'n-Propanol', 'C3H8O'],
    ['C3H6O', 'Acetone', 'C3H6O'], ['CH2O', 'Formaldehyde', 'CH2O'], ['C2H4O', 'Ethylene oxide', 'C2H4O'],
    ['CH3COOH', 'Acetic acid', 'C2H4O2'], ['C2H6O2', 'Ethylene glycol', 'C2H6O2'],
    ['C6H12O6', 'Glucose', 'C6H12O6'], ['C12H22O11', 'Sucrose', 'C12H22O11'],
    ['CO', 'Carbon monoxide', 'CO'], ['CO2', 'Carbon dioxide', 'CO2'], ['C', 'Carbon (coke)', 'C'],
    ['H2', 'Hydrogen', 'H2'], ['O2', 'Oxygen', 'O2'], ['N2', 'Nitrogen', 'N2'], ['Ar', 'Argon', 'Ar'],
    ['He', 'Helium', 'He'], ['H2O', 'Water', 'H2O'], ['NH3', 'Ammonia', 'NH3'], ['NO', 'Nitric oxide', 'NO'],
    ['NO2', 'Nitrogen dioxide', 'NO2'], ['N2O', 'Nitrous oxide', 'N2O'], ['HNO3', 'Nitric acid', 'HNO3'],
    ['S', 'Sulfur', 'S'], ['SO2', 'Sulfur dioxide', 'SO2'], ['SO3', 'Sulfur trioxide', 'SO3'],
    ['H2S', 'Hydrogen sulfide', 'H2S'], ['H2SO4', 'Sulfuric acid', 'H2SO4'], ['Cl2', 'Chlorine', 'Cl2'],
    ['HCl', 'Hydrogen chloride', 'HCl'], ['NaCl', 'Sodium chloride', 'NaCl'], ['NaOH', 'Sodium hydroxide', 'NaOH'],
    ['Na2CO3', 'Sodium carbonate', 'Na2CO3'], ['Na2SO4', 'Sodium sulfate', 'Na2SO4'],
    ['KNO3', 'Potassium nitrate', 'KNO3'], ['KCl', 'Potassium chloride', 'KCl'],
    ['CaCO3', 'Calcium carbonate', 'CaCO3'], ['CaO', 'Calcium oxide', 'CaO'], ['CaOH2', 'Calcium hydroxide', 'Ca(OH)2'],
    ['CaSO4', 'Calcium sulfate', 'CaSO4'], ['Fe', 'Iron', 'Fe'], ['Fe2O3', 'Iron(III) oxide', 'Fe2O3'],
    ['Fe3O4', 'Magnetite', 'Fe3O4'], ['FeS2', 'Pyrite', 'FeS2'], ['SiO2', 'Silica', 'SiO2'],
    ['Al2O3', 'Alumina', 'Al2O3'], ['CuSO4', 'Copper(II) sulfate', 'CuSO4'], ['CH3Cl', 'Chloromethane', 'CH3Cl'],
    ['CH2Cl2', 'Dichloromethane', 'CH2Cl2'], ['CHCl3', 'Chloroform', 'CHCl3'], ['CCl4', 'Carbon tetrachloride', 'CCl4'],
    ['C6H5Cl', 'Chlorobenzene', 'C6H5Cl'], ['C2H4Cl2', 'Dichloroethane', 'C2H4Cl2'], ['C2H3Cl', 'Vinyl chloride', 'C2H3Cl']
  ];

  function U(key, label, cat, behavior, icon, w, h, desc, extra) {
    return Object.assign({ key: key, label: label, cat: cat, behavior: behavior, icon: icon, w: w, h: h, desc: desc }, extra || {});
  }

  FB.UNIT_CATEGORIES = ['Feeds & products', 'Mixing & splitting', 'Reactors', 'Combustion', 'Separation', 'Heat & pressure', 'Custom'];

  FB.UNIT_TYPES_LIST = [
    U('feed', 'Feed', 'Feeds & products', 'feed', 'feed', 90, 30, 'A stream entering the process from outside.'),
    U('product', 'Product', 'Feeds & products', 'product', 'product', 90, 30, 'A stream leaving the process.'),
    U('mixer', 'Mixer', 'Mixing & splitting', 'balance', 'mixer', 46, 46, 'Combines two or more streams into one.'),
    U('splitter', 'Splitter', 'Mixing & splitting', 'split', 'splitter', 46, 46, 'Divides one stream into branches that all have the inlet composition (recycle, purge, bypass).'),
    U('reactor', 'Reactor', 'Reactors', 'react', 'reactor', 56, 70, 'General reactor. Tick the reactions that happen in it.'),
    U('cstr', 'CSTR', 'Reactors', 'react', 'cstr', 60, 70, 'Continuous stirred-tank reactor.'),
    U('pfr', 'Plug-flow reactor', 'Reactors', 'react', 'pfr', 100, 40, 'Tubular (plug-flow) reactor.'),
    U('packedbed', 'Packed-bed reactor', 'Reactors', 'react', 'packedbed', 46, 100, 'Catalytic packed-bed reactor.'),
    U('fermenter', 'Fermenter', 'Reactors', 'react', 'fermenter', 60, 72, 'Bioreactor / fermenter.'),
    U('combustor', 'Combustor', 'Combustion', 'react', 'combustor', 66, 60, 'Burner or combustion chamber. Can generate combustion reactions and use % excess air.', { combustion: true }),
    U('furnace', 'Furnace', 'Combustion', 'react', 'furnace', 66, 74, 'Fired furnace.', { combustion: true }),
    U('boiler', 'Boiler', 'Combustion', 'react', 'boiler', 70, 64, 'Fired boiler (fuel side).', { combustion: true }),
    U('separator', 'Separator', 'Separation', 'balance', 'separator', 72, 52, 'Generic separator: any number of inlets and outlets.'),
    U('distillation', 'Distillation column', 'Separation', 'balance', 'column', 42, 112, 'Splits a feed into distillate and bottoms.'),
    U('flash', 'Flash drum', 'Separation', 'balance', 'flash', 46, 74, 'Splits a feed into vapor and liquid.'),
    U('absorber', 'Absorber', 'Separation', 'balance', 'packed', 42, 106, 'Gas–liquid absorption column.'),
    U('stripper', 'Stripper', 'Separation', 'balance', 'packed', 42, 106, 'Stripping column.'),
    U('scrubber', 'Scrubber', 'Separation', 'balance', 'scrubber', 46, 98, 'Gas scrubber / wash column.'),
    U('extractor', 'Extractor', 'Separation', 'balance', 'extractor', 46, 102, 'Liquid–liquid extraction column.'),
    U('decanter', 'Decanter', 'Separation', 'balance', 'decanter', 94, 44, 'Settler / decanter for immiscible phases.'),
    U('evaporator', 'Evaporator', 'Separation', 'balance', 'evaporator', 60, 70, 'Boils off solvent to concentrate a solution.'),
    U('crystallizer', 'Crystallizer', 'Separation', 'balance', 'crystallizer', 60, 70, 'Produces crystals and mother liquor.'),
    U('dryer', 'Dryer', 'Separation', 'balance', 'dryer', 98, 46, 'Removes moisture from solids.'),
    U('filter', 'Filter', 'Separation', 'balance', 'filter', 68, 52, 'Separates solids (cake) from filtrate.'),
    U('centrifuge', 'Centrifuge', 'Separation', 'balance', 'centrifuge', 52, 52, 'Centrifugal separator.'),
    U('cyclone', 'Cyclone', 'Separation', 'balance', 'cyclone', 46, 82, 'Removes solids from gas.'),
    U('membrane', 'Membrane', 'Separation', 'balance', 'membrane', 94, 46, 'Splits a feed into permeate and retentate.'),
    U('adsorber', 'Adsorber', 'Separation', 'balance', 'adsorber', 42, 98, 'Adsorption bed.'),
    U('humidifier', 'Humidifier', 'Separation', 'balance', 'humidifier', 46, 92, 'Humidifier or dehumidifier.'),
    U('pcondenser', 'Partial condenser', 'Separation', 'balance', 'condenser', 50, 50, 'Condenses part of a vapor: vapor and liquid outlets.'),
    U('heater', 'Heater', 'Heat & pressure', 'pass', 'heater', 46, 46, 'Changes temperature only: outlet = inlet.'),
    U('cooler', 'Cooler', 'Heat & pressure', 'pass', 'cooler', 46, 46, 'Changes temperature only: outlet = inlet.'),
    U('condenser', 'Total condenser', 'Heat & pressure', 'pass', 'condenser', 50, 50, 'Condenses all vapor: outlet = inlet.'),
    U('heatx', 'Heat exchanger', 'Heat & pressure', 'pass', 'heatx', 54, 54, 'Two separate streams: inlet 1 → outlet 1 and inlet 2 → outlet 2 (in the order you connected them).'),
    U('pump', 'Pump', 'Heat & pressure', 'pass', 'pump', 46, 46, 'Raises liquid pressure: outlet = inlet.'),
    U('compressor', 'Compressor', 'Heat & pressure', 'pass', 'compressor', 56, 46, 'Raises gas pressure: outlet = inlet.'),
    U('turbine', 'Turbine', 'Heat & pressure', 'pass', 'turbine', 56, 46, 'Expands gas: outlet = inlet.'),
    U('valve', 'Valve', 'Heat & pressure', 'pass', 'valve', 44, 30, 'Pressure drop only: outlet = inlet.'),
    U('custom', 'Custom unit', 'Custom', 'balance', 'custom', 72, 54, 'Name it anything and choose how it behaves.')
  ];
  FB.UNIT_TYPES = {};
  FB.UNIT_TYPES_LIST.forEach(function (t) { FB.UNIT_TYPES[t.key] = t; });

  FB.BEHAVIORS = {
    balance: { label: 'Separator / mixer', desc: 'Species balance over all inlets and outlets; no reaction.' },
    react: { label: 'Reactor', desc: 'Species balance with reactions (extent, molecular or atomic method).' },
    split: { label: 'Splitter', desc: 'All outlets have the inlet composition.' },
    pass: { label: 'Pass-through', desc: 'Each outlet equals the matching inlet (no composition change).' }
  };

  FB.METHODS = {
    extent: { label: 'Extent of reaction', short: 'Extent', desc: 'Each species: out = in + Σ νᵢⱼ ξⱼ. Unknowns include one extent ξ per reaction.' },
    molecular: { label: 'Molecular species balance', short: 'Molecular', desc: 'Each species: input + generation = output + consumption. Generation and consumption follow the stoichiometry, so each independent reaction adds one unknown.' },
    atomic: { label: 'Atomic species balance', short: 'Atomic', desc: 'Each element: atoms in = atoms out. No reaction terms; reactions are only used to decide which species appear.' }
  };

  /* Spec kinds. Field types: comp, comp2 (second component), reaction, outlet, stream, basis, num, pressure.
     scope: stream | unit | process; behaviors limits unit specs. */
  FB.SPEC_KINDS = {
    ratio: { scope: 'stream', label: 'Mole ratio of two components', fields: [{ k: 'a', t: 'comp', l: 'Moles of' }, { k: 'b', t: 'comp', l: 'per mole of' }, { k: 'value', t: 'num', l: 'Ratio' }] },
    massRatio: { scope: 'stream', label: 'Mass ratio of two components', fields: [{ k: 'a', t: 'comp', l: 'Mass of' }, { k: 'b', t: 'comp', l: 'per mass of' }, { k: 'value', t: 'num', l: 'Ratio' }] },
    flowRatio: { scope: 'stream', label: 'Molar flow ratio to another stream', fields: [{ k: 'other', t: 'stream', l: 'Divided by stream' }, { k: 'value', t: 'num', l: 'Ratio' }], help: 'Total moles of this stream ÷ total moles of the other (e.g. recycle ratio).' },
    massFlowRatio: { scope: 'stream', label: 'Mass flow ratio to another stream', fields: [{ k: 'other', t: 'stream', l: 'Divided by stream' }, { k: 'value', t: 'num', l: 'Ratio' }] },

    conversion: { scope: 'unit', behaviors: ['react'], label: 'Fractional conversion', fields: [{ k: 'comp', t: 'comp', l: 'Reactant' }, { k: 'value', t: 'num', l: 'Conversion (0–1 or %)' }], help: 'Single-pass: (moles in − moles out) ÷ moles in, across this unit.' },
    extent: { scope: 'unit', behaviors: ['react'], methods: ['extent', 'molecular'], label: 'Extent of reaction ξ', fields: [{ k: 'reaction', t: 'reaction', l: 'Reaction' }, { k: 'value', t: 'num', l: 'ξ (mol basis)' }] },
    yield: { scope: 'unit', behaviors: ['react'], label: 'Yield', fields: [{ k: 'product', t: 'comp', l: 'Moles of product formed' }, { k: 'reactant', t: 'comp', l: 'per mole of reactant' }, { k: 'basis', t: 'basis', l: 'Reactant basis' }, { k: 'value', t: 'num', l: 'Yield' }], help: 'Molar yield, without stoichiometric factor.' },
    selectivity: { scope: 'unit', behaviors: ['react'], label: 'Selectivity', fields: [{ k: 'desired', t: 'comp', l: 'Moles of desired product formed' }, { k: 'undesired', t: 'comp', l: 'per mole of undesired product formed' }, { k: 'value', t: 'num', l: 'Selectivity' }] },
    excessAir: { scope: 'unit', behaviors: ['react'], label: '% excess air (O₂)', fields: [{ k: 'value', t: 'num', l: '% excess' }], help: 'O₂ fed = (1 + %/100) × O₂ needed to burn all inlet fuel completely (C→CO₂, H→H₂O, S→SO₂).' },
    excessReactant: { scope: 'unit', behaviors: ['react'], label: '% excess reactant', fields: [{ k: 'comp', t: 'comp', l: 'Excess reactant' }, { k: 'limiting', t: 'comp', l: 'Limiting reactant' }, { k: 'reaction', t: 'reaction', l: 'Stoichiometry from' }, { k: 'value', t: 'num', l: '% excess' }] },
    equilibrium: { scope: 'unit', behaviors: ['react'], label: 'Equilibrium constant (ideal gas Kp)', fields: [{ k: 'reaction', t: 'reaction', l: 'Reaction' }, { k: 'value', t: 'num', l: 'Kp' }, { k: 'pressure', t: 'pressure', l: 'Pressure (atm)' }, { k: 'stream', t: 'outlet', l: 'Outlet at equilibrium' }], help: 'Π (yᵢ P)^νᵢ = Kp, with P in atm.' },
    splitFraction: { scope: 'unit', behaviors: ['split'], label: 'Split fraction to an outlet', fields: [{ k: 'stream', t: 'outlet', l: 'Outlet' }, { k: 'value', t: 'num', l: 'Fraction of inlet (0–1 or %)' }] },
    recovery: { scope: 'unit', behaviors: ['balance', 'react', 'split', 'pass'], label: 'Fraction of a component sent to an outlet', fields: [{ k: 'comp', t: 'comp', l: 'Component' }, { k: 'stream', t: 'outlet', l: 'Outlet' }, { k: 'value', t: 'num', l: 'Fraction of the amount fed (0–1 or %)' }], help: 'Recovery / split of one species: moles in this outlet ÷ moles in all inlets.' },

    overallConversion: { scope: 'process', label: 'Overall conversion', fields: [{ k: 'comp', t: 'comp', l: 'Reactant' }, { k: 'value', t: 'num', l: 'Conversion (0–1 or %)' }], help: '(moles in all feeds − moles in all products) ÷ moles in all feeds.' },
    overallYield: { scope: 'process', label: 'Overall yield', fields: [{ k: 'product', t: 'comp', l: 'Moles of product leaving' }, { k: 'reactant', t: 'comp', l: 'per mole of reactant fed' }, { k: 'value', t: 'num', l: 'Yield' }], help: '(product in all products − product in feeds) ÷ reactant in all feeds.' }
  };

  FB.FLOW_UNITS = {
    'kmol/h': { mol: 'kmol/h', mass: 'kg/h' },
    'mol/s': { mol: 'mol/s', mass: 'g/s' },
    'mol/h': { mol: 'mol/h', mass: 'g/h' },
    'kmol/min': { mol: 'kmol/min', mass: 'kg/min' },
    'lbmol/h': { mol: 'lb-mol/h', mass: 'lbm/h' },
    'mol': { mol: 'mol', mass: 'g' },
    'kmol': { mol: 'kmol', mass: 'kg' }
  };
})(window.FB);
