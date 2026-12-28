    function extractHereRoadType(json) {
      const candidates = [];

      function walk(node) {
        if (!node || typeof node !== 'object') return;

        const functionalClass =
          node.FUNCTIONAL_CLASS ??
          node.functionalClass ??
          node.FC ??
          node.fc;

        const controlledAccess =
          node.CONTROLLED_ACCESS ??
          node.controlledAccess;

        const ramp =
          node.RAMP ??
          node.ramp;

        if (functionalClass != null) {
          let label = `FC${functionalClass}`;

          if (String(controlledAccess).toUpperCase() === 'Y' || controlledAccess === true) {
            label += ' controlled-access';
          }

          if (String(ramp).toUpperCase() === 'Y' || ramp === true) {
            label += ' ramp';
          }

          candidates.push(label);
        }

        for (const v of Object.values(node)) {
          if (v && typeof v === 'object') walk(v);
        }
      }

      walk(json);

      return candidates.length ? candidates[candidates.length - 1] : '';
    }

