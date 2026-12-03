const service = require('../services/greenTreeEquipmentHistoryService')

module.exports = async function greenTreeEquipmentHistory(context, request) {
    context.res = await service.handleGreenTreeEquipmentHistory(request)
}

module.exports._test = service._test
