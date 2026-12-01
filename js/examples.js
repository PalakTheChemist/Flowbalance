/* FlowBalance — worked example problems */
(function (FB) {
  'use strict';

  function lib(ids) {
    return ids.map(function (id) {
      var row = FB.COMPONENT_LIBRARY.find(function (r) { return r[0] === id; });
      return { id: row[0], name: row[1], formula: row[2] };
    });
  }
  var sid = 0;
  function sp(kind, o) { sid++; return Object.assign({ id: 'ex' + sid, kind: kind }, o); }
  function unit(id, type, name, x, y, extra) {
    return Object.assign({ id: id, type: type, name: name, x: x, y: y, reactions: [], specs: [] }, extra || {});
  }
  function stream(id, name, from, to, extra) {
    return Object.assign({ id: id, name: name, from: from, to: to, components: null, specs: [] }, extra || {});
  }
  function base(name, desc, method, flowUnit) {
    return {
      name: name, description: desc,
      settings: { method: method || 'extent', flowUnit: flowUnit || 'kmol/h' },
      components: [], reactions: [], units: [], streams: [], processSpecs: [], equations: []
    };
  }

  FB.EXAMPLES = [
    {
      key: 'distillation', title: 'Distillation column', tag: 'Non-reactive',
      blurb: 'Benzene–toluene feed split into distillate and bottoms with a recovery spec.',
      build: function () {
        var p = base('Distillation of benzene–toluene', '100 kmol/h of 45 mol% benzene is distilled. The distillate is 95 mol% benzene and 8% of the benzene fed leaves in the bottoms. Find every flow.', 'extent', 'kmol/h');
        p.components = lib(['C6H6', 'C7H8']);
        p.units = [
          unit('U1', 'feed', 'Feed', 80, 220),
          unit('U2', 'distillation', 'Column', 330, 220, { specs: [sp('recovery', { comp: 'C6H6', stream: 'S3', value: 0.08 })] }),
          unit('U3', 'product', 'Distillate', 560, 130),
          unit('U4', 'product', 'Bottoms', 560, 310)
        ];
        p.streams = [
          stream('S1', 'F', 'U1', 'U2', { specs: [sp('total', { value: 100 }), sp('x', { comp: 'C6H6', value: 0.45 })] }),
          stream('S2', 'D', 'U2', 'U3', { specs: [sp('x', { comp: 'C6H6', value: 0.95 })] }),
          stream('S3', 'B', 'U2', 'U4')
        ];
        return p;
      }
    },
    {
      key: 'crystallizer', title: 'Evaporator–crystallizer with recycle', tag: 'Non-reactive · mass basis',
      blurb: 'KNO₃ solution concentrated, crystallized, and the mother liquor recycled.',
      build: function () {
        var p = base('KNO3 evaporator–crystallizer', '10,000 kg/h of 20 wt% KNO3 is mixed with recycle, evaporated to 50 wt% KNO3 and crystallized. The filter cake is 93.75 wt% KNO3 (crystals plus adhering solution); the recycled mother liquor is 37.5 wt% KNO3.', 'extent', 'kmol/h');
        p.components = lib(['KNO3', 'H2O']);
        p.settings.basis = 'mass';
        p.units = [
          unit('U1', 'feed', 'Fresh feed', 60, 240),
          unit('U2', 'mixer', 'Mixer', 230, 240),
          unit('U3', 'evaporator', 'Evaporator', 400, 240),
          unit('U4', 'product', 'Water vapor', 560, 110),
          unit('U5', 'crystallizer', 'Crystallizer', 600, 260),
          unit('U6', 'product', 'Crystals', 790, 260)
        ];
        p.streams = [
          stream('S1', 'F', 'U1', 'U2', { specs: [sp('totalMass', { value: 10000 }), sp('w', { comp: 'KNO3', value: 0.2 })] }),
          stream('S2', 'S2', 'U2', 'U3'),
          stream('S3', 'W', 'U3', 'U4', { components: ['H2O'] }),
          stream('S4', 'S4', 'U3', 'U5', { specs: [sp('w', { comp: 'KNO3', value: 0.5 })] }),
          stream('S5', 'P', 'U5', 'U6', { specs: [sp('w', { comp: 'KNO3', value: 0.9375 })] }),
          stream('S6', 'R', 'U5', 'U2', { specs: [sp('w', { comp: 'KNO3', value: 0.375 })] })
        ];
        return p;
      }
    },
    {
      key: 'combustion', title: 'Ethane combustion', tag: 'Reactive · extent method',
      blurb: '50% excess air, 90% conversion, a quarter of the ethane burns to CO.',
      build: function () {
        var p = base('Ethane combustion with CO formation', '100 mol/h of ethane is burned with 50% excess air. 90% of the ethane reacts; of the ethane that reacts, 25% forms CO and the rest forms CO2. Find the flue gas.', 'extent', 'mol/h');
        p.components = lib(['C2H6', 'O2', 'N2', 'CO2', 'CO', 'H2O']);
        p.reactions = [
          { id: 'R1', name: 'R1', equation: 'C2H6 + 3.5 O2 -> 2 CO2 + 3 H2O' },
          { id: 'R2', name: 'R2', equation: 'C2H6 + 2.5 O2 -> 2 CO + 3 H2O' }
        ];
        p.units = [
          unit('U1', 'feed', 'Fuel', 80, 150),
          unit('U2', 'feed', 'Air', 80, 300),
          unit('U3', 'combustor', 'Burner', 330, 220, {
            reactions: ['R1', 'R2'],
            specs: [sp('excessAir', { value: 50 }), sp('conversion', { comp: 'C2H6', value: 0.9 })]
          }),
          unit('U4', 'product', 'Stack', 570, 220)
        ];
        p.streams = [
          stream('S1', 'Fuel', 'U1', 'U3', { components: ['C2H6'], specs: [sp('total', { value: 100 })] }),
          stream('S2', 'Air', 'U2', 'U3', { components: ['O2', 'N2'], specs: [sp('x', { comp: 'O2', value: 0.21 })] }),
          stream('S3', 'Flue', 'U3', 'U4')
        ];
        p.equations = [{ id: 'E1', text: 'Burner.xi.R2 = 0.25 * (Burner.xi.R1 + Burner.xi.R2)', enabled: true }];
        return p;
      }
    },
    {
      key: 'ammonia', title: 'Ammonia loop with recycle and purge', tag: 'Reactive · recycle',
      blurb: 'Single-pass vs overall conversion, inert argon purged from the loop.',
      build: function () {
        var p = base('Ammonia synthesis loop', 'Fresh feed (100 kmol/h) is 24.75% N2, 74.25% H2 and 1% Ar. Single-pass conversion of N2 is 25%. All NH3 is condensed; the gas is split into recycle and purge. Overall N2 conversion is 90%.', 'extent', 'kmol/h');
        p.components = lib(['N2', 'H2', 'Ar', 'NH3']);
        p.reactions = [{ id: 'R1', name: 'R1', equation: 'N2 + 3 H2 -> 2 NH3' }];
        p.units = [
          unit('U1', 'feed', 'Fresh feed', 50, 200),
          unit('U2', 'mixer', 'Mixer', 210, 200),
          unit('U3', 'pfr', 'Converter', 380, 200, { reactions: ['R1'], specs: [sp('conversion', { comp: 'N2', value: 0.25 })] }),
          unit('U4', 'pcondenser', 'Condenser', 560, 200),
          unit('U5', 'product', 'Liquid NH3', 780, 90),
          unit('U6', 'splitter', 'Splitter', 720, 320),
          unit('U7', 'product', 'Purge', 900, 320)
        ];
        p.streams = [
          stream('S1', 'F', 'U1', 'U2', { components: ['N2', 'H2', 'Ar'], specs: [sp('total', { value: 100 }), sp('x', { comp: 'N2', value: 0.2475 }), sp('x', { comp: 'H2', value: 0.7425 })] }),
          stream('S2', 'S2', 'U2', 'U3'),
          stream('S3', 'S3', 'U3', 'U4'),
          stream('S4', 'L', 'U4', 'U5', { components: ['NH3'] }),
          stream('S5', 'G', 'U4', 'U6', { components: ['N2', 'H2', 'Ar'] }),
          stream('S6', 'P', 'U6', 'U7'),
          stream('S7', 'R', 'U6', 'U2')
        ];
        p.processSpecs = [sp('overallConversion', { comp: 'N2', value: 0.9 })];
        return p;
      }
    },
    {
      key: 'atomic', title: 'Ethane dehydrogenation', tag: 'Reactive · atomic method',
      blurb: 'Solved with C and H atom balances instead of an extent.',
      build: function () {
        var p = base('Ethane dehydrogenation (atomic balances)', '100 kmol/min of ethane is fed to a reactor. The product contains 40 kmol/min of H2. Find the product composition using atomic species balances. Switch the method to compare the degree-of-freedom counts.', 'atomic', 'kmol/min');
        p.components = lib(['C2H6', 'C2H4', 'H2']);
        p.reactions = [{ id: 'R1', name: 'R1', equation: 'C2H6 -> C2H4 + H2' }];
        p.units = [
          unit('U1', 'feed', 'Feed', 80, 200),
          unit('U2', 'reactor', 'Reactor', 320, 200, { reactions: ['R1'] }),
          unit('U3', 'product', 'Product', 560, 200)
        ];
        p.streams = [
          stream('S1', 'S1', 'U1', 'U2', { components: ['C2H6'], specs: [sp('total', { value: 100 })] }),
          stream('S2', 'S2', 'U2', 'U3', { specs: [sp('flow', { comp: 'H2', value: 40 })] })
        ];
        return p;
      }
    },
    {
      key: 'equilibrium', title: 'Water–gas shift at equilibrium', tag: 'Reactive · equilibrium',
      blurb: 'Outlet composition from an equilibrium constant (Kp = 1).',
      build: function () {
        var p = base('Water–gas shift equilibrium', 'A feed of 100 mol/h CO and 200 mol/h H2O reaches equilibrium for CO + H2O ⇌ CO2 + H2 with Kp = 1.0. Find the outlet.', 'extent', 'mol/h');
        p.components = lib(['CO', 'H2O', 'CO2', 'H2']);
        p.reactions = [{ id: 'R1', name: 'WGS', equation: 'CO + H2O -> CO2 + H2' }];
        p.units = [
          unit('U1', 'feed', 'Feed', 80, 200),
          unit('U2', 'reactor', 'Shift reactor', 320, 200, { reactions: ['R1'], specs: [sp('equilibrium', { reaction: 'R1', value: 1, pressure: 1, stream: 'S2' })] }),
          unit('U3', 'product', 'Product', 560, 200)
        ];
        p.streams = [
          stream('S1', 'S1', 'U1', 'U2', { components: ['CO', 'H2O'], specs: [sp('flow', { comp: 'CO', value: 100 }), sp('flow', { comp: 'H2O', value: 200 })] }),
          stream('S2', 'S2', 'U2', 'U3')
        ];
        return p;
      }
    }
  ];
})(window.FB);
