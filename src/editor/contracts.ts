import type { DiagramModel } from '../model/types';
import type { RegionProjection } from '../region/contracts';

export interface DiagramEditorProps {
  model: DiagramModel;
  projection: RegionProjection;
  onModelChange: (nextModel: DiagramModel) => void;
}
