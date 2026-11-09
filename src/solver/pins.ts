export interface PinRequirement {
  /** 例如 USART1.TX */
  id: string;
  /** 例如 USART1_TX */
  signal: string;
  /** 候选引脚名（按优先级排序） */
  candidates: string[];
}

export interface PinProblem {
  requirements: PinRequirement[];
  /** 已固定分配：signal -> pin */
  fixed?: Map<string, string>;
  /** 不可用引脚（已被 GPIO 等占用） */
  forbidden?: Set<string>;
}

export interface PinConflict {
  requirement: PinRequirement;
  reason: string;
}

export interface PinSolveResult {
  assignment?: Map<string, string>;
  conflict?: PinConflict;
}

/**
 * 引脚分配：AC-3 简化版 + MRV 回溯。
 * S0 规模很小（< 100 变量），这里用前向检查即可。
 */
export function solvePins(problem: PinProblem): PinSolveResult {
  const fixed = problem.fixed ?? new Map<string, string>();
  const forbidden = problem.forbidden ?? new Set<string>();

  const vars = problem.requirements.filter((r) => !fixed.has(r.signal));
  const used = new Set<string>([...fixed.values()]);
  for (const pin of forbidden) used.add(pin);

  const domains = new Map<string, string[]>();
  for (const req of vars) {
    const domain = req.candidates.filter((p) => !used.has(p) && !forbidden.has(p));
    if (domain.length === 0) {
      return {
        conflict: {
          requirement: req,
          reason: `信号 ${req.signal} 没有可用引脚（候选引脚均已被占用或禁用）`,
        },
      };
    }
    domains.set(req.signal, domain);
  }

  // MRV：候选最少的先分配
  vars.sort((a, b) => (domains.get(a.signal)?.length ?? 0) - (domains.get(b.signal)?.length ?? 0));

  const assignment = new Map<string, string>(fixed);
  const occupied = new Set<string>(used);

  const backtrack = (index: number): boolean => {
    if (index >= vars.length) return true;
    const req = vars[index]!;
    const domain = domains.get(req.signal)!;
    for (const pin of domain) {
      if (occupied.has(pin)) continue;
      assignment.set(req.signal, pin);
      occupied.add(pin);
      if (backtrack(index + 1)) return true;
      occupied.delete(pin);
      assignment.delete(req.signal);
    }
    return false;
  };

  if (!backtrack(0)) {
    const first = vars[0];
    return {
      conflict: {
        requirement: first ?? problem.requirements[0]!,
        reason: '在当前锁定条件下无可行分配，请解除某个引脚锁定',
      },
    };
  }

  return { assignment };
}
