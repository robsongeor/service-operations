import type { JobSaveInput } from '../jobs/types/jobSave.types.ts'
import type { OperatingBranch } from '../jobs/types/operatingBranch.types.ts'
import { buildCoordinatedJobInput } from '../jobs/domain/coordinatedJobCreation.ts'

export function buildCustomerCoordinatedJobInput(
    input: JobSaveInput,
    operatingBranch: OperatingBranch | undefined,
    branchRequired: boolean,
): JobSaveInput {
    return buildCoordinatedJobInput(input, operatingBranch, branchRequired)
}
