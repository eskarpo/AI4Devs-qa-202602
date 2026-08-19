import { Application } from '../../domain/models/Application';
import { getInterviewFlowByPositionService } from './positionService';

interface InterviewStepSummary {
    id: number;
    orderIndex: number;
}

// Desempate entre pasos: primero por orderIndex ascendente y, cuando coinciden
// (el esquema no impone unicidad), por el id más bajo.
const byOrderIndexThenId = (a: InterviewStepSummary, b: InterviewStepSummary) => {
    if (a.orderIndex !== b.orderIndex) {
        return a.orderIndex - b.orderIndex;
    }
    return a.id - b.id;
};

export const advanceCandidateToNextInterviewStep = async (candidateId: number, applicationId: number) => {
    // Ojo con el orden: findOneByPositionCandidateId recibe (applicationId, candidateId).
    const application = await Application.findOneByPositionCandidateId(applicationId, candidateId);
    if (!application) {
        throw new Error('Application not found');
    }

    const { interviewFlow } = await getInterviewFlowByPositionService(application.positionId);
    const interviewSteps = interviewFlow.interviewSteps;

    // currentInterviewStep es una FK a InterviewStep.id, no un orderIndex.
    const currentStep = interviewSteps.filter(step => step.id === application.currentInterviewStep)[0];
    if (!currentStep) {
        throw new Error('Current interview step does not belong to the position flow');
    }

    // Solo se avanza hacia adelante: un paso con el mismo orderIndex no cuenta.
    const remainingSteps = interviewSteps
        .filter(step => step.orderIndex > currentStep.orderIndex)
        .sort(byOrderIndexThenId);

    if (remainingSteps.length === 0) {
        throw new Error('Candidate is already at the last interview step');
    }

    application.currentInterviewStep = remainingSteps[0].id;
    await application.save();

    return application;
};
