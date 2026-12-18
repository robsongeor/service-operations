import type { JobSaveInput } from '../jobs/types/jobSave.types.ts'
import type { OperatingBranch } from '../jobs/types/operatingBranch.types.ts'

export function buildCustomerCoordinatedJobInput(
    input: JobSaveInput,
    operatingBranch: OperatingBranch | undefined,
    branchRequired: boolean,
): JobSaveInput {
    if (branchRequired && operatingBranch === undefined) {
        throw new Error('Your Service Coordination region could not be resolved. Refresh the page and try again.')
    }

    return {
        ...input,
        coordinatorManaged: true,
        ...(operatingBranch !== undefined ? { operatingBranch } : {}),
    }
}
