// netlify/functions/calculate.js
function calcStandardFee(area) {
  if (area <= 500) return 120000;
  if (area <= 1000) return 200000;
  if (area <= 1500) return 290000;
  if (area <= 2000) return 360000;
  return 360000 + (area - 2000) * 140;
}

exports.handler = async function (event) {
  if (event.httpMethod !== "POST") {
    return { statusCode: 405, body: "Method Not Allowed" };
  }

  try {
    const p = JSON.parse(event.body || "{}");

    const totalArea = Math.max(0, Number(p.totalArea) || 0);
    const flyArea = Math.min(totalArea, Math.max(0, Number(p.flyArea) || 0));
    const flyRatio = totalArea > 0 ? flyArea / totalArea : 1;

    let clientQuote = Number(p.clientQuote) || 0;
    let aliyahQuote = Number(p.aliyahQuote) || 0;

    if (p.useAreaCalc && totalArea > 0 && !p.isEditingQuote) {
      clientQuote = calcStandardFee(totalArea);
      aliyahQuote = Math.round((clientQuote * 0.48 * flyRatio) / 1000) * 1000;
    }

    const initCash = Number(p.initCash) || 0;
    const monthlyFixed = Number(p.monthlyFixed) || 0;
    const rawWorkDays = Number(p.annualWorkDays) || 0;
    const annualWorkDays = rawWorkDays > 0 ? rawWorkDays : 250;
    const annualFixed = monthlyFixed * 12;

    const crew = Number(p.spiderCrew) || 0;
    const dayRate = Number(p.spiderDayRate) || 0;
    const tradExecDays = Math.max(0, Number(p.tradExecDays) || 0);
    const tradPrepDays = Math.max(0, Number(p.tradPrepDays) || 0);
    const tradReportDays = Math.max(0, Number(p.tradReportDays) || 0);
    const tradSpiderCost =
      p.spiderPayMode === "daily"
        ? crew * dayRate * tradExecDays
        : Number(p.tradSpiderLump) || 0;

    const tradActiveDays = tradExecDays + tradReportDays;
    const tradGP = clientQuote - tradSpiderCost;
    const tradGM = clientQuote > 0 ? (tradGP / clientQuote) * 100 : 0;
    const tradDailyGP = tradExecDays > 0 ? tradGP / tradExecDays : 0;
    const tradCasesYear = tradExecDays > 0 ? annualWorkDays / tradExecDays : 0;
    const tradAnnualRev = tradCasesYear * clientQuote;
    const tradAnnualCost = tradCasesYear * tradSpiderCost;
    const tradAnnualGP = tradCasesYear * tradGP;
    const tradAnnualNet = tradAnnualGP - annualFixed;
    const tradNetMargin = tradAnnualRev > 0 ? (tradAnnualNet / tradAnnualRev) * 100 : 0;

    const aliyahFlyDays = Math.max(0, Number(p.aliyahFlyDays) || 0);
    const collabSpiderDays = Math.max(0, Number(p.collabSpiderDays) || 0);

    let collabSpiderCost = Number(p.collabSpiderCost) || 0;
    if (p.autoCalcCollabSpider && p.spiderPayMode === "daily" && !p.isEditingCollabCost) {
      collabSpiderCost = crew * dayRate * collabSpiderDays;
    }

    const aliyahPrepDays = Math.max(0, Number(p.aliyahPrepDays) || 0);
    const collabExecDays = Number((aliyahFlyDays + collabSpiderDays).toFixed(1));
    const collabReportDays = Math.max(0, Number(p.collabReportDays) || 0);
    const aliyahModelDays = Math.max(0, Number(p.aliyahModelDays) || 0);

    const collabActiveDays = collabExecDays + collabReportDays;
    const collabTotalCost = aliyahQuote + collabSpiderCost;
    const collabGP = clientQuote - collabTotalCost;
    const collabGM = clientQuote > 0 ? (collabGP / clientQuote) * 100 : 0;
    const collabDailyGP = collabExecDays > 0 ? collabGP / collabExecDays : 0;

    const clientReceivableDays = Math.max(0, Number(p.clientReceivableDays) || 0);
    const cPre = Number(p.clientPrePct) || 0;
    const cMid = Number(p.clientMidPct) || 0;
    const cPost = Number(p.clientPostPct) || 0;
    const cPctSum = cPre + cMid + cPost;

    const aliyahPayableDays = Math.max(0, Number(p.aliyahPayableDays) || 0);
    const pPre = Number(p.payPrePct) || 0;
    const pMid = Number(p.payMidPct) || 0;
    const pPost = Number(p.payPostPct) || 0;
    const pctSum = pPre + pMid + pPost;

    const maxExtraCases =
      collabExecDays > 0 && annualWorkDays > 0
        ? Math.max(0, annualWorkDays / collabExecDays - tradCasesYear)
        : 0;

    const tiers = [
      { name: "0% 原案量不變", eff: 0 },
      { name: "40% 保守磨合", eff: 0.4 },
      { name: "80% 務實基準", eff: 0.8 },
      { name: "100% 理想滿載", eff: 1.0 },
    ];

    const execDaysDiff = tradExecDays - collabExecDays;
    const reportDaysDiff = tradReportDays - collabReportDays;
    const totalSavedDaysPerCase = tradActiveDays - collabActiveDays;

    const tierResults = tiers.map((t) => {
      const casesYear = tradCasesYear + maxExtraCases * t.eff;
      const extraCases = casesYear - tradCasesYear;
      const casesGrowthPct = tradCasesYear > 0 ? (extraCases / tradCasesYear) * 100 : 0;
      const annRev = casesYear * clientQuote;
      const annCost = casesYear * collabTotalCost;
      const annGP = casesYear * collabGP;
      const annNet = annGP - annualFixed;
      const netMargin = annRev > 0 ? (annNet / annRev) * 100 : 0;
      return {
        ...t,
        casesYear,
        extraCases,
        casesGrowthPct,
        annRev,
        annCost,
        annGP,
        annNet,
        netMargin,
      };
    });

    const base80 = tierResults[2];

    const clientPostWeight = cPctSum > 0 ? (cMid * 0.4 + cPost) / cPctSum : 1;
    const tradCashLockDays = Math.round((tradExecDays + tradReportDays + clientReceivableDays) * clientPostWeight);
    const collabCashLockDays = Math.round((collabExecDays + collabReportDays + clientReceivableDays) * clientPostWeight);
    const savedLockDays = tradCashLockDays - collabCashLockDays;

    const weeks = 26;
    const weeklyFixed = annualFixed / 52;
    let tradCashArr = [initCash];
    let collabCashArr = [initCash];
    let cTrad = initCash;
    let cCollab = initCash;

    const tradIntervalW = tradCasesYear > 0 ? 52 / tradCasesYear : 9999;
    const collabIntervalW = base80.casesYear > 0 ? 52 / base80.casesYear : 9999;

    for (let w = 1; w <= weeks; w++) {
      cTrad -= weeklyFixed;
      cCollab -= weeklyFixed;

      if (tradCasesYear > 0) {
        const tradStarts = Math.floor(w / tradIntervalW) - Math.floor((w - 1) / tradIntervalW);
        if (tradStarts > 0) {
          cTrad += tradStarts * clientQuote * (cPre / 100);
          cTrad -= tradStarts * tradSpiderCost * 0.7;
        }
        const tradMidW = Math.max(1, Math.round(tradExecDays / 5));
        if (w > tradMidW) {
          const tMidEv = Math.floor((w - tradMidW) / tradIntervalW) - Math.floor((w - 1 - tradMidW) / tradIntervalW);
          if (tMidEv > 0) cTrad += tMidEv * clientQuote * (cMid / 100);
        }
        const tradLagW = Math.round((tradExecDays + tradReportDays + clientReceivableDays) / 5);
        if (w > tradLagW) {
          const tradFinishes = Math.floor((w - tradLagW) / tradIntervalW) - Math.floor((w - 1 - tradLagW) / tradIntervalW);
          if (tradFinishes > 0) {
            cTrad += tradFinishes * clientQuote * (cPost / 100);
            cTrad -= tradFinishes * tradSpiderCost * 0.3;
          }
        }
      }

      if (base80.casesYear > 0) {
        const collabStarts = Math.floor(w / collabIntervalW) - Math.floor((w - 1) / collabIntervalW);
        if (collabStarts > 0) {
          cCollab += collabStarts * clientQuote * (cPre / 100);
          cCollab -= collabStarts * aliyahQuote * (pPre / 100);
        }
        const collabMidW = Math.max(1, Math.round(collabExecDays / 5));
        if (w > collabMidW) {
          const midEvents = Math.floor((w - collabMidW) / collabIntervalW) - Math.floor((w - 1 - collabMidW) / collabIntervalW);
          if (midEvents > 0) {
            cCollab += midEvents * clientQuote * (cMid / 100);
            cCollab -= midEvents * (collabSpiderCost + aliyahQuote * (pMid / 100));
          }
        }
        const aliyahPostW = Math.max(1, Math.round((collabExecDays + aliyahModelDays + collabReportDays + aliyahPayableDays) / 5));
        if (w > aliyahPostW) {
          const postPayEvents = Math.floor((w - aliyahPostW) / collabIntervalW) - Math.floor((w - 1 - aliyahPostW) / collabIntervalW);
          if (postPayEvents > 0) {
            cCollab -= postPayEvents * (aliyahQuote * (pPost / 100));
          }
        }
        const collabFinLagW = Math.round((collabExecDays + collabReportDays + clientReceivableDays) / 5);
        if (w > collabFinLagW) {
          const collabFinishes = Math.floor((w - collabFinLagW) / collabIntervalW) - Math.floor((w - 1 - collabFinLagW) / collabIntervalW);
          if (collabFinishes > 0) {
            cCollab += collabFinishes * clientQuote * (cPost / 100);
          }
        }
      }

      tradCashArr.push(cTrad);
      collabCashArr.push(cCollab);
    }

    const periods = [1, 5, annualWorkDays / 12, annualWorkDays / 4, annualWorkDays];
    const pCases = periods.map((d) => (tradExecDays > 0 ? d / tradExecDays : 0));
    const pRev = pCases.map((c) => c * clientQuote);
    const pCost = pCases.map((c) => c * tradSpiderCost);
    const pGP = pCases.map((c) => c * tradGP);
    const pFixed = [annualFixed / annualWorkDays, annualFixed / 50, monthlyFixed, monthlyFixed * 3, annualFixed];
    const pNet = pGP.map((g, i) => g - pFixed[i]);
    const pNetMargin = pNet.map((n, i) => (pRev[i] > 0 ? (n / pRev[i]) * 100 : 0));
    const breakEvenMonth = tradGP > 0 ? monthlyFixed / tradGP : 0;

    return {
      statusCode: 200,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        totalArea, flyArea, flyRatio, clientQuote, aliyahQuote, initCash, monthlyFixed, annualFixed, annualWorkDays,
        tradPrepDays, tradExecDays, tradReportDays, tradActiveDays, tradSpiderCost, tradGP, tradGM, tradDailyGP,
        tradCasesYear, tradAnnualRev, tradAnnualCost, tradAnnualGP, tradAnnualNet, tradNetMargin,
        aliyahFlyDays, collabSpiderDays, collabSpiderCost, collabTotalCost, aliyahPrepDays, collabExecDays,
        aliyahModelDays, collabReportDays, collabActiveDays, collabGP, collabGM, collabDailyGP,
        execDaysDiff, reportDaysDiff, totalSavedDaysPerCase, clientReceivableDays, cPre, cMid, cPost, cPctSum,
        aliyahPayableDays, pPre, pMid, pPost, pctSum, tierResults, tradCashLockDays, collabCashLockDays, savedLockDays,
        pCases, pRev, pCost, pGP, pFixed, pNet, pNetMargin, breakEvenMonth, tradCashArr, collabCashArr,
      }),
    };
  } catch (err) {
    return { statusCode: 400, body: JSON.stringify({ error: "Invalid request payload" }) };
  }
};