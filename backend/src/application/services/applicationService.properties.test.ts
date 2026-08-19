import fc from 'fast-check';
import { advanceCandidateToNextInterviewStep } from './applicationService';
import { Application } from '../../domain/models/Application';
import { getInterviewFlowByPositionService } from './positionService';

jest.mock('../../domain/models/Application', () => ({
  Application: { findOneByPositionCandidateId: jest.fn() },
}));

jest.mock('./positionService', () => ({
  getInterviewFlowByPositionService: jest.fn(),
}));

const findApplication = Application.findOneByPositionCandidateId as jest.Mock;
const findFlow = getInterviewFlowByPositionService as jest.Mock;

const CANDIDATE_ID = 42;
const APPLICATION_ID = 77;
const POSITION_ID = 5;

interface Step {
  id: number;
  interviewFlowId: number;
  interviewTypeId: number;
  name: string;
  orderIndex: number;
}

const flowWith = (steps: Step[]) => ({
  positionName: 'Generated Position',
  interviewFlow: { id: 1, description: 'Generated flow', interviewSteps: steps },
});

const applicationAtStep = (currentInterviewStep: number) => ({
  id: APPLICATION_ID,
  positionId: POSITION_ID,
  candidateId: CANDIDATE_ID,
  applicationDate: new Date('2024-01-01'),
  currentInterviewStep,
  notes: null,
  save: jest.fn().mockResolvedValue(undefined),
});

// --- Arbitraries ---------------------------------------------------------
// Modelan las reglas REALES del esquema, no un flujo idealizado:
//   - id es PK: único.
//   - orderIndex NO es único (prisma/seed.ts crea dos pasos con orderIndex 2)
//     ni contiguo: nada en schema.prisma lo obliga.

// NOTA DE COMPATIBILIDAD: fast-check 4.x declara fc.constant<const T> y
// fc.constantFrom<const T>, que usan `const type parameters` de TypeScript 5.0.
// Este repo compila con TypeScript 4.9.5, que no entiende esa sintaxis y degrada
// ambas firmas a "0 argumentos". Por eso NO se usan aquí: la selección se hace
// por índice con fc.nat, que tipa correctamente bajo 4.9.
const stepsArbitrary: fc.Arbitrary<Step[]> = fc
  .uniqueArray(fc.integer({ min: 1, max: 500 }), { minLength: 1, maxLength: 8 })
  .chain((ids: number[]) =>
    fc
      .array(fc.integer({ min: 1, max: 5 }), { minLength: ids.length, maxLength: ids.length })
      .map((orderIndexes: number[]) =>
        ids.map((id, i) => ({
          id,
          interviewFlowId: 1,
          interviewTypeId: 1,
          name: `Step ${id}`,
          orderIndex: orderIndexes[i],
        })),
      ),
  );

// Un flujo junto con un step actual que SÍ pertenece a él.
const flowAndCurrentStep: fc.Arbitrary<{ steps: Step[]; currentId: number }> =
  stepsArbitrary.chain((steps: Step[]) =>
    fc.nat({ max: steps.length - 1 }).map((i: number) => ({ steps, currentId: steps[i].id })),
  );

// El mismo flujo, más una permutación completa de sus steps.
const flowCurrentAndShuffle: fc.Arbitrary<{ steps: Step[]; currentId: number; shuffled: Step[] }> =
  flowAndCurrentStep.chain((base) =>
    fc
      .shuffledSubarray(base.steps, { minLength: base.steps.length, maxLength: base.steps.length })
      .map((shuffled: Step[]) => ({ steps: base.steps, currentId: base.currentId, shuffled })),
  );

const stepById = (steps: Step[], id: number) => steps.filter((s) => s.id === id)[0];

const arrange = (steps: Step[], currentId: number) => {
  jest.clearAllMocks();
  const application = applicationAtStep(currentId);
  findApplication.mockResolvedValue(application);
  findFlow.mockResolvedValue(flowWith(steps));
  return application;
};

const LAST_STEP_ERROR = 'Candidate is already at the last interview step';
const FOREIGN_STEP_ERROR = 'Current interview step does not belong to the position flow';

describe('advanceCandidateToNextInterviewStep [PROPIEDADES]', () => {
  it('P1: the resulting step always belongs to the flow', async () => {
    await fc.assert(
      fc.asyncProperty(flowAndCurrentStep, async ({ steps, currentId }) => {
        const application = arrange(steps, currentId);
        const current = stepById(steps, currentId);
        const hasLater = steps.some((s) => s.orderIndex > current.orderIndex);
        fc.pre(hasLater);

        const result = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

        const flowIds = steps.map((s) => s.id);
        expect(flowIds.indexOf(result.currentInterviewStep)).toBeGreaterThanOrEqual(0);
        expect(application.currentInterviewStep).toBe(result.currentInterviewStep);
      }),
      { numRuns: 300 },
    );
  });

  it('P2: the resulting step always has a strictly greater orderIndex', async () => {
    await fc.assert(
      fc.asyncProperty(flowAndCurrentStep, async ({ steps, currentId }) => {
        arrange(steps, currentId);
        const current = stepById(steps, currentId);
        fc.pre(steps.some((s) => s.orderIndex > current.orderIndex));

        const result = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

        const next = stepById(steps, result.currentInterviewStep);
        expect(next.orderIndex).toBeGreaterThan(current.orderIndex);
      }),
      { numRuns: 300 },
    );
  });

  it('P3: no step is skipped — nothing sits between current and next', async () => {
    await fc.assert(
      fc.asyncProperty(flowAndCurrentStep, async ({ steps, currentId }) => {
        arrange(steps, currentId);
        const current = stepById(steps, currentId);
        fc.pre(steps.some((s) => s.orderIndex > current.orderIndex));

        const result = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

        const next = stepById(steps, result.currentInterviewStep);
        const skipped = steps.filter(
          (s) => s.orderIndex > current.orderIndex && s.orderIndex < next.orderIndex,
        );
        expect(skipped).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });

  it('P4: on an orderIndex tie, no step with the same order has a lower id', async () => {
    await fc.assert(
      fc.asyncProperty(flowAndCurrentStep, async ({ steps, currentId }) => {
        arrange(steps, currentId);
        const current = stepById(steps, currentId);
        fc.pre(steps.some((s) => s.orderIndex > current.orderIndex));

        const result = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

        const next = stepById(steps, result.currentInterviewStep);
        const tied = steps.filter((s) => s.orderIndex === next.orderIndex);
        const lowestTiedId = tied.reduce((min, s) => (s.id < min ? s.id : min), tied[0].id);
        expect(next.id).toBe(lowestTiedId);
      }),
      { numRuns: 300 },
    );
  });

  it('P5: when no step has a greater orderIndex, it refuses and persists nothing', async () => {
    await fc.assert(
      fc.asyncProperty(flowAndCurrentStep, async ({ steps, currentId }) => {
        const application = arrange(steps, currentId);
        const current = stepById(steps, currentId);
        fc.pre(!steps.some((s) => s.orderIndex > current.orderIndex));

        await expect(
          advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID),
        ).rejects.toThrow(LAST_STEP_ERROR);

        expect(application.save).not.toHaveBeenCalled();
        expect(application.currentInterviewStep).toBe(currentId);
      }),
      { numRuns: 300 },
    );
  });

  it('P6: a current step outside the flow is always rejected', async () => {
    await fc.assert(
      fc.asyncProperty(
        stepsArbitrary,
        fc.integer({ min: 1000, max: 2000 }),
        async (steps, foreignId) => {
          const application = arrange(steps, foreignId);

          await expect(
            advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID),
          ).rejects.toThrow(FOREIGN_STEP_ERROR);

          expect(application.save).not.toHaveBeenCalled();
        },
      ),
      { numRuns: 200 },
    );
  });

  it('P7: the result does not depend on the order of the interviewSteps array', async () => {
    await fc.assert(
      fc.asyncProperty(
        flowCurrentAndShuffle,
        async ({ steps, currentId, shuffled }) => {
          const current = stepById(steps, currentId);
          fc.pre(steps.some((s) => s.orderIndex > current.orderIndex));

          arrange(steps, currentId);
          const a = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);
          const first = a.currentInterviewStep;

          arrange(shuffled, currentId);
          const b = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

          expect(b.currentInterviewStep).toBe(first);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('P8: advancing persists exactly once', async () => {
    await fc.assert(
      fc.asyncProperty(flowAndCurrentStep, async ({ steps, currentId }) => {
        const application = arrange(steps, currentId);
        const current = stepById(steps, currentId);
        fc.pre(steps.some((s) => s.orderIndex > current.orderIndex));

        await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

        expect(application.save).toHaveBeenCalledTimes(1);
      }),
      { numRuns: 300 },
    );
  });

  it('P9: it either advances forward or reports the last step, never anything else', async () => {
    await fc.assert(
      fc.asyncProperty(flowAndCurrentStep, async ({ steps, currentId }) => {
        arrange(steps, currentId);
        const current = stepById(steps, currentId);

        try {
          const result = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);
          const next = stepById(steps, result.currentInterviewStep);
          expect(next.orderIndex).toBeGreaterThan(current.orderIndex);
        } catch (error: any) {
          expect(error.message).toBe(LAST_STEP_ERROR);
          expect(steps.some((s) => s.orderIndex > current.orderIndex)).toBe(false);
        }
      }),
      { numRuns: 500 },
    );
  });
});
