import type { DiplomaticMotive } from '@meridian/sim-core';

// Each message describes what the sending court believed when it made its decision.
const messages: Record<DiplomaticMotive, string> = {
  'lost-cities': '상대 궁정은 자국민이 세운 도시를 되찾고 싶어합니다.',
  'victory-threat': '상대 궁정은 승리 경쟁에서 당신을 더 큰 위협으로 봅니다.',
  'military-balance': '상대 궁정은 자신들의 전력이 더 강하다고 믿습니다.',
  'nearby-frontier': '상대 궁정은 당신의 인접 변경이 손이 닿는다고 봅니다.',
  'hostile-relations': '상대 궁정은 당신의 문명을 불신합니다.',
  'other-war': '상대 궁정은 당신의 병력이 다른 전쟁에 묶여 있다고 믿습니다.',
  'territorial-prize': '상대 궁정은 당신의 영토를 빼앗는 것을 전리품으로 봅니다.',
  'united-nations': '상대 궁정은 문화 승리를 위해 국제 연합 장악을 노립니다.',
  'intercept-launch': '상대 궁정은 당신의 우주선이 도착하기 전에 원래 수도를 점령하려 합니다.',
  'tribute-leverage': '상대 궁정은 군사적 우위로 대가를 요구할 수 있다고 믿습니다.',
  'coalition': '상대 궁정은 선두를 저지하려는 연합에 가담했습니다.',
};

export function diplomaticMotive(motive?: DiplomaticMotive) {
  return motive && Object.hasOwn(messages, motive) ? messages[motive] : '';
}
