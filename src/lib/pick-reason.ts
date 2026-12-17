import { SPOT_NAME } from "./pump-features";

type Coin = {
  spotTop: { exchange: string; share: number } | null;
  spotToPerp: number | null;
};

/** 점수를 올린 지표 하나를 문장으로. label·bucket 은 모델이 쓰는 지표 이름과 구간 이름 */
export function reason(c: Coin, label: string, bucket: string) {
  const text = bucket.replace(/ \(.*\)$/, "");
  switch (label) {
    case "현물 거래가 몰린 곳":
      return c.spotTop
        ? `현물 거래의 ${Math.round(c.spotTop.share * 100)}%가 ${SPOT_NAME[c.spotTop.exchange]}에 몰려 있음`
        : "해외 현물 거래가 없음";
    case "현물 ÷ 선물 거래대금":
      return c.spotToPerp === null
        ? text
        : `현물 거래대금이 선물의 ${Math.round(c.spotToPerp * 100)}%뿐`;
    case "국내 원화 상장":
      return `국내 원화 ${text}`;
    case "선물 상장 후 경과":
      return `선물 상장 ${text}`;
    case "직전 14일 가격 범위":
      return `14일 변동폭 ${text}`;
    case "당일 거래대금 급증":
      return `거래대금이 평소의 ${text}`;
    case "직전 7일 수익률":
      return `7일 수익률 ${text}`;
    case "역대 고점 대비 위치":
      return `역대 고점 대비 ${text}`;
    case "바이낸스 알파":
      return text === "알파 토큰" ? "바이낸스 알파 토큰" : "바이낸스 알파 아님";
    case "30일 펀딩 음수 비율":
      return `30일 펀딩 음수 비율 ${text}`;
    default:
      return text;
  }
}
