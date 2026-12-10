/* Partner review projections for the rendered S4–S7 activities. */
(function (window) {
  'use strict';

  const {register} = window.DashboardReviewSettings;
  const parameter = (label, value, unit) => unit ? {label, value, unit} : {label, value};
  const toggle = (label, value) => parameter(label, value ? 1 : 0, '0 = off, 1 = on');
  const preset = (id, label) => ({kind: 'preset', id, label});
  const custom = label => ({kind: 'custom', label});

  function result(scenario, parameters) {
    return Object.values(parameters).every(entry => Number.isFinite(entry.value))
      ? {scenario, parameters}
      : null;
  }

  function ready(screen, part) {
    const activity = window.DashboardActivityHealth?.getActivity(screen + ':' + part);
    return activity?.instance.status === 'ready' && !activity.error && activity.result.status === 'valid';
  }

  function registerLesson(screen, projections) {
    register(screen, view => {
      if (!Object.hasOwn(projections, view)) return null;
      const controller = window[screen + 'Screen']?.current()?.controller(view);
      if (!controller || !ready(screen, view)) return null;
      return projections[view](controller);
    });
  }

  function rainfall(controls) {
    if (!Number.isFinite(controls?.timing) || !Number.isFinite(controls?.volume)) return null;
    return window.MarneModelInputs.descriptor(controls.timing, controls.volume);
  }

  function rainfallScenario(info) {
    return info.key === 'custom' ? custom('Custom rainfall') : preset(info.key, info.label);
  }

  function rainfallParameters(info, keyPrefix = '', labelPrefix = '') {
    return {
      [keyPrefix + 'annual_rainfall']: parameter(labelPrefix + 'Annual rainfall', info.annual_rainfall_mm, 'mm'),
      [keyPrefix + 'seasonal_delay']: parameter(labelPrefix + 'Seasonal rainfall delay', info.seasonal_delay_months, 'template months')
    };
  }

  function rainfallComparison(reference) {
    return {
      compare_rainfall: toggle('Rainfall comparison', Boolean(reference)),
      ...(reference && rainfallParameters(reference, 'reference_', 'Reference · '))
    };
  }

  function monthParameter(index) {
    return parameter('Displayed water-year month', index + 1, 'April = 1');
  }

  function allocationParameters(controls) {
    return {
      allocation: parameter('Allocation', controls.allocationPercent, '%'),
      expected_take: parameter('Expected take', controls.expectedTakePercent, '%')
    };
  }

  function userTypeParameters(controls) {
    const policy = window.UserTypesCalculation.policy();
    return {
      licensed_allocation: parameter('Licensed allocation', controls.allocationPercent, '%'),
      licensed_expected_take: parameter('Licensed expected take', controls.licensedExpectedTakePercent, '%'),
      stock_domestic_expected_take: parameter('Stock and domestic expected take', controls.nonLicensedExpectedTakePercent, '%'),
      licensed_annual_reference: parameter('Licensed annual capacity reference', policy.licensed_reference_ml_per_year, 'ML/year'),
      stock_domestic_annual_reference: parameter('Stock and domestic annual capacity reference', policy.non_licensed_reference_ml_per_year, 'ML/year')
    };
  }

  registerLesson('S4', {
    explore() {
      // The presentation can replace the rainfall comparison with a 100% allocation case.
      const latest = window.AllocationUserResults.getLatest(4);
      const controls = latest?.selected?.controls;
      const selected = rainfall(controls);
      const reference = latest?.comparisonMode === 'rainfall' ? rainfall(latest.comparison?.controls) : null;
      if (!selected || (latest.comparisonMode === 'rainfall' && !reference)) return null;
      const population = window.MarneModelInputs.config.population;
      return result(rainfallScenario(selected), {
        ...rainfallParameters(selected),
        ...rainfallComparison(reference),
        ...allocationParameters(controls),
        compare_allocation: toggle('100% allocation comparison', latest.comparisonMode === 'allocation'),
        ...(latest.comparisonMode === 'allocation' && {
          reference_allocation: parameter('Reference allocation', latest.comparison.controls.allocationPercent, '%')
        }),
        dam_count: parameter('Number of dams', population.number_of_dams),
        dam_capacity: parameter('Combined dam storage capacity', population.capacity_ml, 'ML')
      });
    },
    model(controller) {
      const {comparison, month, contextLabel} = controller.getState();
      const controls = comparison?.selected?.controls;
      const selected = rainfall(controls);
      if (!selected || !comparison.reference) return null;
      const context = controller.snapshot().context;
      return result(context === 'copied' ? custom(contextLabel) : preset(context, contextLabel), {
        ...rainfallParameters(selected),
        ...allocationParameters(controls),
        reference_allocation: parameter('Reference allocation', comparison.reference.controls.allocationPercent, '%'),
        dam_count: parameter('Number of dams', comparison.selected.damCount),
        dam_capacity: parameter('Combined dam storage capacity', comparison.selected.capacity, 'ML'),
        displayed_month: monthParameter(month)
      });
    }
  });

  registerLesson('S5', {
    explore(controller) {
      const latest = window.AllocationUserResults.getLatest(5);
      const controls = latest?.selected?.controls;
      const selected = rainfall(controls);
      const reference = latest?.comparisonMode === 'rainfall' ? rainfall(latest.comparison?.controls) : null;
      if (!selected || (latest.comparisonMode === 'rainfall' && !reference)) return null;
      const example = controller.getState().holderExample;
      return result(rainfallScenario(selected), {
        ...rainfallParameters(selected),
        ...rainfallComparison(reference),
        ...userTypeParameters(controls),
        ...(example && {
          holder_full_allocation: parameter('Each example holder · full allocation', example.fullAllocationML, 'ML'),
          holder_available_water: parameter('Each example holder · water available', example.availableWaterML, 'ML'),
          holder_dry_case: toggle('Dry example', example.supply === 'dry'),
          holder_lower_demand: parameter('Lower-demand holder · expected take', example.holders[0].expectedTakeML, 'ML'),
          holder_higher_demand: parameter('Higher-demand holder · expected take', example.holders[1].expectedTakeML, 'ML')
        }),
        compare_allocation: toggle('100% allocation comparison', latest.comparisonMode === 'allocation'),
        ...(latest.comparisonMode === 'allocation' && {
          reference_licensed_allocation: parameter('Reference licensed allocation', latest.comparison.controls.allocationPercent, '%')
        })
      });
    },
    model(controller) {
      const state = controller.getState();
      const controls = state.result?.controls;
      const selected = rainfall(controls);
      if (!selected || !state.reference) return null;
      return result(custom('Fixed rainfall allocation experiment'), {
        ...rainfallParameters(selected),
        ...userTypeParameters(controls),
        reference_licensed_allocation: parameter('Reference licensed allocation', state.reference.controls.allocationPercent, '%')
      });
    }
  });

  const bypassSettings = {
    'no-bypasses': [false, false],
    'licensed-only': [true, false],
    'all-bypasses': [true, true]
  };

  function bypassParameters(scenario, keyPrefix = '', labelPrefix = '') {
    const [licensed, stockDomestic] = bypassSettings[scenario];
    return {
      [keyPrefix + 'licensed_bypasses']: toggle(labelPrefix + 'Licensed bypasses', licensed),
      [keyPrefix + 'stock_domestic_bypass']: toggle(labelPrefix + 'Stock and domestic bypass', stockDomestic)
    };
  }

  registerLesson('S6', {
    explore(controller) {
      if (controller.diagnostics().phase !== 'completed') return null;
      const {scenario, scenarioLabel} = controller.getLowFlowSnapshot();
      return result(preset(scenario, scenarioLabel), bypassParameters(scenario));
    },
    model(controller) {
      const event = controller.getState().result;
      if (event?.status !== 'valid') return null;
      const {flow, bypass, follow, receiverFraction} = event.request.inputs;
      return result(custom('Single short event'), {
        inflow_rate: parameter('Incoming flow rate', flow, 'relative flow rate'),
        event_duration: parameter('Event duration', event.time_support.duration, 'relative duration'),
        upstream_bypass: toggle('Upstream bypass', bypass),
        receiving_dam: toggle('Follow into a receiving dam', follow),
        ...(follow && {receiver_opening_storage: parameter('Receiving dam opening fullness', receiverFraction * 100, '%')})
      });
    }
  });

  registerLesson('S7', {
    explore() {
      if (!ready('S7', 'seasonal-presentation')) return null;
      const presentation = window.S7Screen.current().controller('seasonal-presentation');
      // Use the committed series, since a control change can queue another render.
      const series = presentation?.getLegacySnapshot().series;
      const selected = series?.find(entry => entry.role === 'selected')?.model;
      const reference = series?.find(entry => entry.role === 'reference')?.model;
      const info = rainfall(selected?.info);
      if (!info) return null;
      const compareBypass = Boolean(reference && selected.scenario !== reference.scenario);
      const referenceRainfall = reference && !compareBypass ? rainfall(reference.info) : null;
      if (reference && !compareBypass && !referenceRainfall) return null;
      return result(rainfallScenario(info), {
        ...rainfallParameters(info),
        ...bypassParameters(selected.scenario),
        ...rainfallComparison(referenceRainfall),
        compare_bypasses: toggle('Bypass comparison', compareBypass),
        ...(compareBypass && bypassParameters(reference.scenario, 'reference_', 'Reference · '))
      });
    },
    model(controller) {
      const {inputs, results} = controller.getState();
      const [historic, current] = results || [];
      if (historic?.status !== 'valid' || current?.status !== 'valid') return null;
      const first = rainfall(historic.request.inputs.info);
      const second = rainfall(current.request.inputs.info);
      if (!first || !second) return null;
      return result(custom('Seasonal rainfall comparison'), {
        ...rainfallParameters(first, 'historic_', 'Historic · '),
        ...rainfallParameters(second, 'current_', 'Current · '),
        ...bypassParameters(historic.request.inputs.scenario),
        displayed_month: monthParameter(inputs.month),
        show_month_end: toggle('Show month-end water level', inputs.waterState === 'end')
      });
    }
  });
})(window);
