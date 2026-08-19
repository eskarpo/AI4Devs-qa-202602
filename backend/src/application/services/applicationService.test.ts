import { advanceCandidateToNextInterviewStep } from './applicationService';
import { Application } from '../../domain/models/Application';
import { getInterviewFlowByPositionService } from './positionService';

// Ambos colaboradores se mockean con factory explícita en lugar de automock:
// Application.ts y positionService.ts ejecutan `new PrismaClient()` al cargarse,
// y la factory evita que ese módulo llegue a evaluarse. Ningún test toca la BD.
jest.mock('../../domain/models/Application', () => ({
  Application: { findOneByPositionCandidateId: jest.fn() },
}));

jest.mock('./positionService', () => ({
  getInterviewFlowByPositionService: jest.fn(),
}));

const findApplication = Application.findOneByPositionCandidateId as jest.Mock;
const findFlow = getInterviewFlowByPositionService as jest.Mock;

// --- Fixtures ------------------------------------------------------------
// La forma del flujo replica exactamente la que devuelve hoy
// getInterviewFlowByPositionService (positionService.ts:53-66).

const step = (id: number, orderIndex: number, name: string) => ({
  id,
  interviewFlowId: 1,
  interviewTypeId: 1,
  name,
  orderIndex,
});

const flowWith = (steps: any[]) => ({
  positionName: 'Senior Backend Engineer',
  interviewFlow: {
    id: 1,
    description: 'Standard flow',
    interviewSteps: steps,
  },
});

// Ids (10/20/30) deliberadamente descorrelacionados de los orderIndex (1/2/3)
// para detectar cualquier confusión entre ambos.
const STEP_SCREENING = step(10, 1, 'Initial Screening');
const STEP_TECHNICAL = step(20, 2, 'Technical Interview');
const STEP_MANAGER = step(30, 3, 'Manager Interview');
const CANONICAL_FLOW = [STEP_SCREENING, STEP_TECHNICAL, STEP_MANAGER];

const CANDIDATE_ID = 42;
const APPLICATION_ID = 77;
const POSITION_ID = 5;

const applicationAtStep = (currentInterviewStep: number) => ({
  id: APPLICATION_ID,
  positionId: POSITION_ID,
  candidateId: CANDIDATE_ID,
  applicationDate: new Date('2024-01-01'),
  currentInterviewStep,
  notes: null,
  save: jest.fn().mockResolvedValue(undefined),
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('advanceCandidateToNextInterviewStep', () => {
  describe('camino feliz', () => {
    it('should move the application to the step with the next orderIndex', async () => {
      // Arrange
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.currentInterviewStep).toBe(STEP_TECHNICAL.id);
    });

    it('should persist the step id and not its orderIndex', async () => {
      // Arrange
      // currentInterviewStep es una FK a InterviewStep.id (schema.prisma),
      // no un orderIndex. Este test falla si la implementación guarda el orden.
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.currentInterviewStep).toBe(20);
      expect(application.currentInterviewStep).not.toBe(2);
    });

    it('should persist the change exactly once', async () => {
      // Arrange
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.save).toHaveBeenCalledTimes(1);
    });

    it('should return the updated application', async () => {
      // Arrange
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      const result = await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(result).toBe(application);
      expect(result.currentInterviewStep).toBe(STEP_TECHNICAL.id);
    });

    it('should advance through every intermediate step', async () => {
      // Arrange
      const application = applicationAtStep(STEP_TECHNICAL.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.currentInterviewStep).toBe(STEP_MANAGER.id);
    });
  });

  describe('interacción con los colaboradores', () => {
    it('should query the application with (applicationId, candidateId) in that order', async () => {
      // Arrange
      // La firma del servicio es (candidateId, applicationId), pero
      // Application.findOneByPositionCandidateId los recibe al revés.
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(findApplication).toHaveBeenCalledWith(APPLICATION_ID, CANDIDATE_ID);
    });

    it('should look up the flow using the positionId taken from the application', async () => {
      // Arrange
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(findFlow).toHaveBeenCalledWith(POSITION_ID);
    });
  });

  describe('orden de los pasos', () => {
    it('should ignore array order and use orderIndex', async () => {
      // Arrange
      // positionService.ts:40-44 no aplica orderBy, así que el array puede
      // llegar en cualquier orden.
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith([STEP_MANAGER, STEP_TECHNICAL, STEP_SCREENING]));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.currentInterviewStep).toBe(STEP_TECHNICAL.id);
    });

    // Con ids crecientes a la par que orderIndex, ordenar por id a secas da el
    // mismo resultado que ordenar por orderIndex: el comparador quedaría sin
    // verificar. Aquí los ids van DELIBERADAMENTE al revés que el orden.
    it('should prefer orderIndex over id when the two disagree', async () => {
      // Arrange
      const current = step(5, 1, 'Current');
      const nextByOrder = step(90, 2, 'Next by orderIndex');
      const laterButLowerId = step(10, 3, 'Later but lower id');
      const application = applicationAtStep(current.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith([current, nextByOrder, laterButLowerId]));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.currentInterviewStep).toBe(nextByOrder.id);
      expect(application.currentInterviewStep).not.toBe(laterButLowerId.id);
    });

    it('should jump to the next existing orderIndex when they are not contiguous', async () => {
      // Arrange
      // Nada en el esquema obliga a que orderIndex sea contiguo.
      const first = step(10, 1, 'First');
      const far = step(20, 9, 'Far');
      const application = applicationAtStep(first.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith([first, far]));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.currentInterviewStep).toBe(far.id);
    });
  });

  describe('errores controlados', () => {
    it('should fail when the application does not exist', async () => {
      // Arrange
      findApplication.mockResolvedValue(null);

      // Act + Assert
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID))
        .rejects.toThrow('Application not found');
    });

    it('should not look up the flow when the application does not exist', async () => {
      // Arrange
      findApplication.mockResolvedValue(null);

      // Act
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID)).rejects.toThrow();

      // Assert
      expect(findFlow).not.toHaveBeenCalled();
    });

    it('should fail when the candidate is already at the last step', async () => {
      // Arrange
      const application = applicationAtStep(STEP_MANAGER.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act + Assert
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID))
        .rejects.toThrow('Candidate is already at the last interview step');
    });

    it('should not persist anything when already at the last step', async () => {
      // Arrange
      const application = applicationAtStep(STEP_MANAGER.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID)).rejects.toThrow();

      // Assert
      expect(application.save).not.toHaveBeenCalled();
      expect(application.currentInterviewStep).toBe(STEP_MANAGER.id);
    });

    it('should fail when the current step does not belong to the flow', async () => {
      // Arrange
      const application = applicationAtStep(999);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act + Assert
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID))
        .rejects.toThrow('Current interview step does not belong to the position flow');
    });

    it('should not persist anything when the current step is foreign to the flow', async () => {
      // Arrange
      const application = applicationAtStep(999);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith(CANONICAL_FLOW));

      // Act
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID)).rejects.toThrow();

      // Assert
      expect(application.save).not.toHaveBeenCalled();
    });

    it('should propagate a missing position', async () => {
      // Arrange
      // getInterviewFlowByPositionService lanza 'Position not found' (positionService.ts:49).
      findApplication.mockResolvedValue(applicationAtStep(STEP_SCREENING.id));
      findFlow.mockRejectedValue(new Error('Position not found'));

      // Act + Assert
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID))
        .rejects.toThrow('Position not found');
    });

    it('should treat an empty flow as a step foreign to the flow', async () => {
      // Arrange
      const application = applicationAtStep(STEP_SCREENING.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith([]));

      // Act + Assert
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID))
        .rejects.toThrow('Current interview step does not belong to the position flow');
    });

    it('should treat a single-step flow as already at the last step', async () => {
      // Arrange
      const only = step(10, 1, 'Only');
      const application = applicationAtStep(only.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith([only]));

      // Act + Assert
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID))
        .rejects.toThrow('Candidate is already at the last interview step');
    });
  });

  describe('orderIndex duplicado [REGLA CONFIRMADA]', () => {
    // prisma/seed.ts crea DOS pasos con orderIndex: 2 y el esquema no impone
    // unicidad. Regla de desempate acordada: entre pasos con el mismo
    // orderIndex gana el de menor id, y un paso NO avanza lateralmente hacia
    // otro de su mismo orderIndex.
    // Consecuencia con el seed actual: un candidato en 'Technical Interview'
    // (orderIndex 2) no puede avanzar, porque 'Manager Interview' comparte
    // ese mismo orderIndex en lugar de tener el 3.

    it('should pick the lowest id among steps sharing the next orderIndex', async () => {
      // Arrange
      const first = step(10, 1, 'First');
      const tieB = step(30, 2, 'Tie B');
      const tieA = step(20, 2, 'Tie A');
      const application = applicationAtStep(first.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith([first, tieB, tieA]));

      // Act
      await advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID);

      // Assert
      expect(application.currentInterviewStep).toBe(tieA.id);
    });

    it('should not advance sideways to a step with the same orderIndex', async () => {
      // Arrange
      const first = step(10, 1, 'First');
      const tieA = step(20, 2, 'Tie A');
      const tieB = step(30, 2, 'Tie B');
      const application = applicationAtStep(tieA.id);
      findApplication.mockResolvedValue(application);
      findFlow.mockResolvedValue(flowWith([first, tieA, tieB]));

      // Act + Assert
      await expect(advanceCandidateToNextInterviewStep(CANDIDATE_ID, APPLICATION_ID))
        .rejects.toThrow('Candidate is already at the last interview step');
    });
  });
});
