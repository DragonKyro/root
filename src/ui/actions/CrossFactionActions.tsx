import React from 'react';
import { RiverfolkServicesPanel } from './RiverfolkServicesPanel';
import { CorvidExposurePanel } from './CorvidExposurePanel';
import { CouncilEntreatPanel } from './CouncilEntreatPanel';
import { DiasporaNegotiatePanel } from './DiasporaNegotiatePanel';
import { HirelingsPanel } from './HirelingsPanel';
import { LandmarksPanel } from './LandmarksPanel';
import type { FactionActionProps } from './types';

/**
 * Actions the active player can take that belong to ANOTHER faction's or a shared
 * component's rules (Exposure, Entreating, Negotiations, Riverfolk services) plus
 * hirelings and landmarks. Each panel decides whether it applies and returns null otherwise.
 */
export const CrossFactionActions: React.FC<FactionActionProps> = (props) => (
  <>
      <RiverfolkServicesPanel {...props} />
      <CorvidExposurePanel {...props} />
      <CouncilEntreatPanel {...props} />
      <DiasporaNegotiatePanel {...props} />
      <HirelingsPanel {...props} />
      <LandmarksPanel {...props} />
  </>
);
