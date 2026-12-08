import React from 'react';
import { IrtSimulator } from './IrtSimulator';
import { NormalScaleRuler } from './NormalScaleRuler';
import { ReliabilityCalcViz } from './ReliabilityCalcViz';
import { PosnerCueingViz } from './PosnerCueingViz';
import { AttentionModelsViz } from './AttentionModelsViz';
import { SerialPositionViz } from './SerialPositionViz';
import { LateralInhibitionViz } from './LateralInhibitionViz';
import { DevDesignsMatrix } from './DevDesignsMatrix';
import { SusceptibilityChart } from './SusceptibilityChart';
import { DevTimelineViz } from './DevTimelineViz';
import { InfantParadigmTree } from './InfantParadigmTree';

export const VisualizerHost: React.FC<{ widgetId: string | null }> = ({ widgetId }) => {
  if (!widgetId) return null;
  switch (widgetId) {
    case 'IrtSimulator':
      return <IrtSimulator />;
    case 'NormalScaleRuler':
      return <NormalScaleRuler />;
    case 'ReliabilityCalcViz':
      return <ReliabilityCalcViz />;
    case 'PosnerCueingViz':
      return <PosnerCueingViz />;
    case 'AttentionModelsViz':
      return <AttentionModelsViz />;
    case 'SerialPositionViz':
      return <SerialPositionViz />;
    case 'LateralInhibitionViz':
      return <LateralInhibitionViz />;
    case 'DevDesignsMatrix':
      return <DevDesignsMatrix />;
    case 'SusceptibilityChart':
      return <SusceptibilityChart />;
    case 'DevTimelineViz':
      return <DevTimelineViz />;
    case 'InfantParadigmTree':
      return <InfantParadigmTree />;
    default:
      return null;
  }
};
