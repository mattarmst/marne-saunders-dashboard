(function (dashboard) {
  'use strict';

  const registry = dashboard.DashboardReviewSettings;
  const ready = (screen, view) => dashboard.DashboardActivityHealth
    ?.getActivity(`${screen}:${view}`)?.result.status === 'valid';
  const custom = label => ({kind: 'custom', label});
  const rainfallScenario = (id, label) => id === 'historic' || id === 'current'
    ? {kind: 'preset', id, label}
    : custom('Custom rainfall');

  function projection(scenario, rows) {
    if (!rows.every(([, , value]) => Number.isFinite(value))) return null;
    const parameters = Object.fromEntries(rows.map(([key, label, value, unit]) =>
      [key, unit ? {label, value, unit} : {label, value}]));
    return {scenario, parameters};
  }

  function rainfallRows(inputs, prefix = '', labelPrefix = '') {
    return [
      [`${prefix}annual_rainfall_mm`, `${labelPrefix}Annual rainfall`, inputs.annual_rainfall_mm, 'mm'],
      [`${prefix}seasonal_delay_months`, `${labelPrefix}Seasonal delay`, inputs.seasonal_delay_months, 'template months']
    ];
  }

  function trialRows(result, prefix = '', labelPrefix = '') {
    return [
      ...rainfallRows(result.inputs, prefix, labelPrefix),
      [`${prefix}reference_threshold_mm`, `${labelPrefix}Reference threshold L₀`, result.inputs.L_reference_mm, 'mm'],
      [`${prefix}effective_threshold_mm`, `${labelPrefix}Effective threshold L`, result.L_effective_mm, 'mm'],
      [`${prefix}runoff_response_mm`, `${labelPrefix}Runoff response F`, result.inputs.F_mm, 'mm']
    ];
  }

  registry.register('S1', view => {
    if (!['explore', 'model'].includes(view) || !ready('S1', view)) return null;
    const state = dashboard.S1Preview?.snapshot();
    if (!state) return null;
    if (view === 'explore') {
      const [selected, reference] = state.lastExploreExamples;
      if (state.exploreError || !selected?.result?.inputs || selected.result.result_id !== state.exploreResult?.result_id) return null;
      const rows = rainfallRows(selected.result.inputs);
      rows.push(['compare_rainfall', 'Rainfall comparison enabled', Number(Boolean(reference))]);
      if (reference) rows.push(...rainfallRows(reference.result.inputs, 'comparison_', `${reference.label}: `));
      return projection(rainfallScenario(selected.id, selected.label), rows);
    }

    const [trial, ...references] = state.lastScienceExamples;
    if (state.scienceError || !trial?.result?.inputs || trial.result.result_id !== state.scienceResult?.result_id) return null;
    const rows = trialRows(trial.result);
    for (const reference of references) {
      if (reference.id !== 'historic' && reference.id !== 'current') continue;
      // These lines use the trial rainfall, not each preset's default rainfall.
      rows.push(...trialRows(reference.result, `comparison_${reference.id}_`, `${reference.label} comparison: `));
    }
    return projection(custom('Rainfall–runoff trial'), rows);
  });

  function exploreRows(evaluation, screen, prefix = '', labelPrefix = '') {
    const {controls, raw} = evaluation;
    // Use the dashboard's physical interpretation of the legacy slider positions.
    const inputs = dashboard.MarneModelInputs.controls(controls.timing, controls.volume);
    const rows = rainfallRows(inputs, prefix, labelPrefix);
    if (screen === 'S2') {
      rows.push(
        [`${prefix}dam_capacity_ml`, `${labelPrefix}Dam capacity`, raw.capacityML, 'ML'],
        [`${prefix}opening_storage_percent`, `${labelPrefix}Opening storage`, controls.startingStorage, '% of capacity']
      );
    } else {
      rows.push(
        [`${prefix}dam_count`, `${labelPrefix}Number of dams`, raw.damCount],
        [`${prefix}total_capacity_ml`, `${labelPrefix}Combined dam capacity`, raw.totalCapacityML, 'ML']
      );
    }
    return rows;
  }

  function exploreDams(instance, screen) {
    const result = instance?.controller('explore')?.getOutput()?.getLatest();
    const selected = result?.selected;
    const scenario = selected?.request?.scenario;
    if (!scenario || !selected.controls || !selected.raw) return null;
    const rows = exploreRows(selected, screen);
    const reference = result.comparison;
    const comparingDams = screen === 'S3' && result.comparisonMode === 'dam_configuration';
    rows.push(['compare_rainfall', 'Rainfall comparison enabled', Number(Boolean(reference) && !comparingDams)]);
    if (screen === 'S3') rows.push(['compare_dams', 'Dam configuration comparison enabled', Number(comparingDams)]);
    if (reference) {
      const label = reference.request.scenario.label;
      rows.push(...exploreRows(reference, screen, 'comparison_', `${label}: `));
    }
    return projection(rainfallScenario(scenario.scenario_id, scenario.label), rows);
  }

  registry.register('S2', view => {
    if (!['explore', 'model'].includes(view) || !ready('S2', view)) return null;
    const instance = dashboard.S2Screen?.current();
    if (view === 'explore') return exploreDams(instance, 'S2');
    const state = instance?.controller('model')?.getState();
    const result = state?.lastResult;
    const inputs = instance?.getConfiguration().science?.screens?.S2?.experiment;
    if (!state?.initialised || !result || !inputs) return null;
    return projection(custom('Single dam capture experiment'), [
      ['dam_capacity_ml', 'Dam capacity', result.capacity, 'ML'],
      ['opening_storage_percent', 'Opening storage', result.startingStoragePercent, '% of capacity'],
      ['reference_opening_storage_percent', 'Reference opening storage', result.referenceStartingStorage, '% of capacity'],
      ['show_year_end', 'Show end-of-year water level', Number(state.displayedWater.state === 'end'), '0 = start, 1 = end'],
      ['annual_inflow_ml', 'Annual incoming runoff', inputs.annual_inflow_ml, 'ML'],
      ['annual_direct_rainfall_mm', 'Annual direct rainfall depth', inputs.direct_rainfall_mm, 'mm'],
      ['annual_evaporation_depth_mm', 'Annual evaporation depth', result.parameters.evapDepth, 'mm']
    ]);
  });

  registry.register('S3', view => {
    if (!['explore', 'model'].includes(view) || !ready('S3', view)) return null;
    const instance = dashboard.MultipleDamsScreen?.current();
    if (view === 'explore') return exploreDams(instance, 'S3');
    const state = instance?.controller('model')?.getState();
    const result = state?.result;
    if (!result) return null;
    const rows = [
      ['dam_count', 'Number of full dams', result.selected.damCount],
      ['reference_dam_count', 'Reference number of full dams', result.reference.damCount],
      ['total_capacity_ml', 'Shared combined dam capacity', result.capacity_ml, 'ML'],
      ['show_explore_groups', 'Explore group overlay enabled', Number(state.showGroups)]
    ];
    if (state.showGroups && state.explore) {
      rows.push(
        ['explore_dam_count', 'Explore overlay: number of dams', state.explore.damCount],
        ['explore_total_capacity_ml', 'Explore overlay: combined dam capacity', state.explore.totalCapacityML, 'ML']
      );
    }
    return projection(custom('Full dam geometry comparison'), rows);
  });
})(window);
