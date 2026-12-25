// The outlines of shapes, in a box 1000 wide and high, by the names
// PowerPoint has for them. A rectangle, a rounded one and an ellipse are
// drawn without one.

import { $t } from '@commonplace/words'

export const PATHS = {
  line: 'M0 0L1000 1000',
  straightConnector1: 'M0 0L1000 1000',
  bentConnector3: 'M0 0H500V1000H1000',
  bentConnector2: 'M0 0H1000V1000',
  curvedConnector3: 'M0 0C500 0 500 1000 1000 1000',
  triangle: 'M500 0L1000 1000H0Z',
  rtTriangle: 'M0 0L1000 1000H0Z',
  diamond: 'M500 0L1000 500L500 1000L0 500Z',
  flowChartDecision: 'M500 0L1000 500L500 1000L0 500Z',
  parallelogram: 'M250 0H1000L750 1000H0Z',
  trapezoid: 'M250 0H750L1000 1000H0Z',
  pentagon: 'M500 0L1000 382L809 1000H191L0 382Z',
  hexagon: 'M250 0H750L1000 500L750 1000H250L0 500Z',
  octagon: 'M293 0H707L1000 293V707L707 1000H293L0 707V293Z',
  homePlate: 'M0 0H750L1000 500L750 1000H0Z',
  chevron: 'M0 0H750L1000 500L750 1000H0L250 500Z',
  rightArrow: 'M0 250H600V0L1000 500L600 1000V750H0Z',
  leftArrow: 'M1000 250H400V0L0 500L400 1000V750H1000Z',
  upArrow: 'M250 1000V400H0L500 0L1000 400H750V1000Z',
  downArrow: 'M250 0V600H0L500 1000L1000 600H750V0Z',
  leftRightArrow: 'M0 500L250 0V250H750V0L1000 500L750 1000V750H250V1000Z',
  star5: 'M500 0L618 382H1000L691 618L809 1000L500 764L191 1000L309 618L0 382H382Z',
  mathPlus: 'M350 0H650V350H1000V650H650V1000H350V650H0V350H350Z',
  wedgeRectCallout: 'M0 0H1000V780H440L290 1000V780H0Z',
  plus: 'M250 0H750V250H1000V750H750V1000H250V750H0V250H250Z'
}

export const isLine = (shape) => /^(line|.*Connector\d?)$/.test(shape || '')

// What there is to add: [{ shape, name, w, h, ends }].
export const SHAPES = [
  { shape: 'rect', name: $t('Rectangle') },
  { shape: 'round', name: $t('Rounded rectangle') },
  { shape: 'ellipse', name: $t('Ellipse'), w: 220, h: 220 },
  { shape: 'triangle', name: $t('Triangle'), w: 220 },
  { shape: 'diamond', name: $t('Diamond'), w: 220, h: 220 },
  { shape: 'hexagon', name: $t('Hexagon'), w: 230 },
  { shape: 'star5', name: $t('Star'), w: 210 },
  { shape: 'wedgeRectCallout', name: $t('Speech bubble'), h: 150 },
  { shape: 'chevron', name: $t('Chevron'), w: 200, h: 110 },
  { shape: 'homePlate', name: $t('Step'), w: 220, h: 110 },
  { shape: 'rightArrow', name: $t('Block arrow'), w: 220, h: 110 }
]
export const LINES = [
  { shape: 'line', name: $t('Line') },
  { shape: 'line', name: $t('Arrow'), ends: 'end' },
  { shape: 'line', name: $t('Two-way arrow'), ends: 'both' },
  { shape: 'bentConnector3', name: $t('Elbow arrow'), ends: 'end', h: 120 }
]
