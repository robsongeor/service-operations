import { applicationAccessFromEnvironment } from '../../auth/applicationAccess'
import CustomerRelationshipPicker from '../shared/customer-relationship/CustomerRelationshipPicker'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useActiveMsalAccount } from '../../auth/useActiveMsalAccount'
import { getSignedInUserInfo } from '../../auth/signedInUser'
import { useEquipmentManager } from '../equipment/hooks/useEquipmentManager'
import { useEquipmentJobHistory } from '../equipment/hooks/useEquipmentJobHistory'
import EquipmentDrawer from '../equipment/components/EquipmentDrawer'
import EquipmentDataQualityIndicator from '../equipment/components/EquipmentDataQualityIndicator'
import { compareEquipmentDataQuality } from '../equipment/dataQuality/equipmentDataQuality'
import BulkEquipmentImportDrawer from '../equipment/components/BulkEquipmentImportDrawer'
import SiteSettingsDrawer from './SiteSettingsDrawer'
import EquipmentTransferDrawer from './EquipmentTransferDrawer'
import { canUseBulkEquipmentImport } from '../equipment/utils/bulkEquipmentImport'
import { isRoadRegistered } from '../equipment/compliance/equipmentCompliance'
import { useJobs } from '../jobs/hooks/useJobs'
import JobCreateDrawer, { type JobCreateInitialValues } from '../jobs/components/JobCreateDrawer'
import JobEditDrawer from '../jobs/components/JobEditDrawer'
import JobCompletionWorkflow from '../jobs/components/JobCompletionWorkflow'
import type { Job } from '../jobs/types/job.types'
import { isOpenJob } from '../jobs/types/jobOpen'
import type { Equipment } from '../jobs/types/equipment.types'
import type { EquipmentCreateInitialValues } from '../equipment/types/equipmentManager.types'
import type { Customer } from '../jobs/types/customer.types'
import type { Site } from '../jobs/types/site.types'
import { calculateHoursRemaining, calculatePrimaryForecastAdjustedService } from '../equipment/servicePlans/servicePlanStatus'
import { resolveEffectiveServicePlans } from '../equipment/servicePlans/servicePlanCalculations'
import { calculateEquipmentUsageForecast } from '../equipment/servicePlans/equipmentUsageForecast'
import { SERVICE_TYPE_OPTIONS } from '../equipment/servicePlans/equipmentServicePlan.types'
import { MAINTENANCE_PROFILES } from '../equipment/servicePlans/maintenanceConfiguration'
import { EQUIPMENT_SERVICING_STATUSES } from '../equipment/types/equipmentServicingStatus'
import CustomerDrawer, { type CustomerDraft, type CustomerDrawerTab } from './CustomerDrawer'
import { customerContactsFromSiteLinks, type CustomerContact } from './customerContact.types'
import { usePurchaseOrderRecipients } from './usePurchaseOrderRecipients'
import CustomerJobsTab from './CustomerJobsTab'
import CustomerQuotesTab from './CustomerQuotesTab'
import CustomerServicingTab from './CustomerServicingTab'
import SearchableSelect from '../shared/searchable-select/SearchableSelect'
import MetricStrip, { type MetricStripItem } from '../shared/metric-strip/MetricStrip'
import PageHeader from '../shared/page-header/PageHeader'
import PageSettingsButton from '../shared/settings/PageSettingsButton'
import { formatWofDateOnly, getWofDueStatus } from '../wof/utils/wofRules'
import { useSiteChecks } from '../site-checks/hooks/useSiteChecks'
import { useCustomerDashboardData } from './useCustomerDashboardData'
import { buildSiteCheckDashboardProjection } from '../site-checks/domain/siteCheckDashboard'
import { SITE_CHECK_FREQUENCY_OPTIONS } from '../site-checks/types/siteCheck.types'
import { currentNewZealandDateOnly } from '../shared/dates/dateOnly'
import {
    getCustomerDashboardViewStateKey,
    restoreCustomerDashboardSelection,
    saveCustomerDashboardSelection,
} from './customerDashboardViewState'
import {
    customerSiteEquipmentCsvFilename,
    customerSiteEquipmentCsvText,
} from './customerSiteEquipmentCsv'
import './CustomerDashboardScreen.css'
import { useQuoteEditorOverlay } from '../quotes/QuoteEditorOverlayContext'
import { useOperationalScreenReady } from '../shared/data/OperationalScreenPerformanceContext'
import { useServiceCoordination } from '../jobs/hooks/useServiceCoordination'
import { SERVICE_COORDINATION_BRANCH_ENABLED } from '../jobs/domain/serviceCoordinationConfig'
import { buildCustomerCoordinatedJobInput } from './customerJobCreation'

const dateFormatter = new Intl.DateTimeFormat('en-NZ', { dateStyle: 'medium' })
const CUSTOMER_DASHBOARD_AUTO_EXPAND_SITE_LIMIT = 2
const CUSTOMER_DASHBOARD_AUTO_EXPAND_EQUIPMENT_LIMIT = 10
type SiteCustomerReference = {
    _gr_customer_value?: string
    gr_Customer?: {
        gr_customerid: string
        gr_name: string
    }
}
type SiteEquipmentSortKey = 'fleet' | 'wofExpiry' | 'dataStatus'
type SiteEquipmentSort = { key: SiteEquipmentSortKey; direction: 'asc' | 'desc' }
const DEFAULT_SITE_EQUIPMENT_SORT: SiteEquipmentSort = { key: 'fleet', direction: 'asc' }

function display(value?: string | number | null) {
    return value == null || value === '' ? '-' : value
}

function getSiteCustomerId(site: SiteCustomerReference): string {
    return site.gr_Customer?.gr_customerid || site._gr_customer_value || ''
}

function hasCustomer(site: SiteCustomerReference, customerId: string): boolean {
    return getSiteCustomerId(site).toLowerCase() === customerId.toLowerCase()
}

export default function CustomerDashboardScreen({ readOnly = false }: { readOnly?: boolean }) {
    const quoteEditor = useQuoteEditorOverlay()
    const [searchParams, setSearchParams] = useSearchParams()
    const activeAccount = useActiveMsalAccount()
    const access = applicationAccessFromEnvironment(activeAccount)
    const canCreateRestricted = readOnly && access.canCreateEquipmentDestination
    const [relationshipQuery, setRelationshipQuery] = useState('')
    const retainedCreatedCustomer = useRef<Customer | null>(null)
    const signedInUser = getSignedInUserInfo(activeAccount)
    const serviceCoordination = useServiceCoordination()
    const viewStorageKey = signedInUser ? getCustomerDashboardViewStateKey(signedInUser.storageId) : null
    const bulkImportAllowed = !readOnly && canUseBulkEquipmentImport(signedInUser)
    const [selectedCustomerId, setSelectedCustomerId] = useState(() => viewStorageKey
        ? restoreCustomerDashboardSelection(viewStorageKey)
        : '')
    const [activeTab, setActiveTab] = useState<'sites' | 'servicing' | 'jobs' | 'quotes' | 'contacts' | 'info'>('sites')
    const customerData = useCustomerDashboardData(selectedCustomerId, {
        loadQuotes: activeTab === 'quotes' && access.canViewQuotes,
        loadManagementData: !readOnly || activeTab === 'servicing',
    })
    const {
        customers,
        isLoading: isCustomerListLoading,
        isSaving,
        loadError: customerListLoadError,
        saveError,
        reload,
        clearSaveError,
        updateSites,
        loadSiteInductionDocuments,
        uploadSiteInductionDocuments,
        deleteSiteInductionDocument,
        downloadSiteInductionDocument,
        updateEquipment,
        updateEquipmentServicingStatuses,
        updateEquipmentMaintenanceProfiles,
        loadEquipmentServicePlans,
        createEquipment: createDashboardEquipment,
        createCustomer: createDashboardCustomer,
        updateCustomer: updateDashboardCustomer,
        createSite: createDashboardSite,
        saveEquipmentMaintenanceHistory,
        deleteEquipment,
        transferEquipment,
    } = useEquipmentManager({
        loadGlobalOperationalData: false,
        scopedData: {
            equipment: customerData.equipment,
            sites: customerData.sites,
            servicePlans: customerData.servicePlans,
        },
        onScopedDataChanged: customerData.refetch,
    })
    const {
        equipmentList: jobEquipmentList,
        mechanics,
        mechanicsLoading,
        mechanicsError,
        retryMechanics,
        sites: jobSites,
        customers: jobCustomers,
        siteContacts,
        servicePlans: jobServicePlans,
        scheduleOptions,
        officeUpdates,
        createJob,
        createCustomer: createJobCustomer,
        createSite: createJobSite,
        createContactForSite,
        createEquipment: createJobEquipment,
        createScheduleOption,
        updateScheduleOption,
        deleteScheduleOption,
        updateJob,
        deleteJob,
        updateJobCardStatus,
        sendPrimaryJobEmail,
        sendAssignmentJobEmail,
        createJobAssignment,
        deleteJobAssignment,
        createJobOfficeUpdate,
        updateJobOfficeAttention,
        completionRequest,
        isCompletingJob,
        completionError,
        completeStandardJob,
        completeServiceJob,
        completeWofJob,
        setupEquipmentMaintenance,
        cancelJobCompletion,
        isLoading: isJobsLoading,
        loadError: jobsLoadError,
        fetchJobForDrawer,
        fetchJobCardDetails,
        fetchJobPhotoBody,
        prepareJobReferenceData,
        loadJobQuotes,
        loadJobAssignments,
        searchEquipmentForEditor,
        searchCustomersForEditor,
        loadCustomerSitesForEditor,
        loadSiteContactsForEditor,
        loadEquipmentForEditor,
        loadEquipmentServicePlansForEditor,
        referenceDataStatus,
        referenceDataError,
    } = useJobs({
        loadGlobalOperationalData: false,
        scopedData: {
            jobs: customerData.jobs,
            equipment: customerData.equipment,
            sites: customerData.sites,
            servicePlans: customerData.servicePlans,
            scheduleOptions: customerData.scheduleOptions,
            officeUpdates: customerData.officeUpdates,
        },
        onScopedDataChanged: customerData.refetch,
    })
    const equipment = customerData.equipment
    const sites = customerData.sites
    const servicePlans = customerData.servicePlans
    const operationalJobs = customerData.jobs
    const isLoading = isCustomerListLoading || (Boolean(selectedCustomerId) && customerData.isLoading)
    const loadError = customerListLoadError || customerData.error
    useOperationalScreenReady('Customer Dashboard', !isLoading)
    const [editingEquipment, setEditingEquipment] = useState<Equipment | null>(null)
    const [creatingEquipmentInitialValues, setCreatingEquipmentInitialValues] = useState<EquipmentCreateInitialValues | null>(null)
    const [bulkImportSite, setBulkImportSite] = useState<Site | null>(null)
    const [bulkImportSuccess, setBulkImportSuccess] = useState('')
    const [siteSettingsSite, setSiteSettingsSite] = useState<Site | null>(null)
    const [transferSite, setTransferSite] = useState<Site | null>(null)
    const [transferSuccess, setTransferSuccess] = useState('')
    const [expandedSitesByCustomer, setExpandedSitesByCustomer] = useState<Record<string, Record<string, boolean>>>({})
    const [equipmentSortBySite, setEquipmentSortBySite] = useState<Record<string, SiteEquipmentSort>>({})
    const [creatingJobInitialValues, setCreatingJobInitialValues] = useState<JobCreateInitialValues | null>(null)
    const [pendingJobCreateInitialValues, setPendingJobCreateInitialValues] = useState<JobCreateInitialValues | null>(null)
    const [jobCreatePreparationError, setJobCreatePreparationError] = useState('')
    const [editingJob, setEditingJob] = useState<Job | null>(null)
    const [customerDrawerMode, setCustomerDrawerMode] = useState<'create' | 'edit' | null>(null)
    const [customerDrawerInitialTab, setCustomerDrawerInitialTab] = useState<CustomerDrawerTab>('info')
    const [editingSiteId, setEditingSiteId] = useState('')
    const [siteSuccess, setSiteSuccess] = useState('')
    const siteSettingsTriggerRefs = useRef<Record<string, HTMLButtonElement | null>>({})
    const sitesHeadingRef = useRef<HTMLHeadingElement>(null)
    const equipmentJobHistory = useEquipmentJobHistory(editingEquipment?.gr_equipmentid)

    const openEquipment = useCallback((record: Equipment) => {
        setEditingEquipment(record)
    }, [])

    const openEquipmentHistoryJob = useCallback((job: Job) => {
        setEditingJob(job)
    }, [])

    const openDashboardJob = useCallback((job: Job) => {
        setEditingJob(job)
    }, [])

    const editingEquipmentId = editingEquipment?.gr_equipmentid.toLowerCase() ?? ''
    const visibleEquipmentJobs = useMemo(() => {
        const authoritativeJobs = new Map(operationalJobs.map((job) => [job.gr_jobid.toLowerCase(), job]))
        const reconciled = equipmentJobHistory.jobs.map((job) => authoritativeJobs.get(job.gr_jobid.toLowerCase()) ?? job)
        const focusedJobIds = new Set(reconciled.map((job) => job.gr_jobid.toLowerCase()))
        const newlyCreated = operationalJobs.filter((job) =>
            editingEquipmentId
            && job.gr_Equipment?.gr_equipmentid.toLowerCase() === editingEquipmentId
            && !focusedJobIds.has(job.gr_jobid.toLowerCase()),
        )
        return [...reconciled, ...newlyCreated]
    }, [editingEquipmentId, equipmentJobHistory.jobs, operationalJobs])
    const currentEditingEquipment = editingEquipment
        ? equipment.find((item) => item.gr_equipmentid.toLowerCase() === editingEquipment.gr_equipmentid.toLowerCase()) ?? editingEquipment
        : null

    const completeStandardFromDashboard = async (...args: Parameters<typeof completeStandardJob>) => {
        await completeStandardJob(...args)
        await customerData.refetch()
    }

    const completeServiceFromDashboard = async (...args: Parameters<typeof completeServiceJob>) => {
        await completeServiceJob(...args)
        await customerData.refetch()
    }

    const completeWofFromDashboard = async (...args: Parameters<typeof completeWofJob>) => {
        await completeWofJob(...args)
        await customerData.refetch()
    }

    useEffect(() => {
        if (!viewStorageKey) return
        saveCustomerDashboardSelection(viewStorageKey, selectedCustomerId)
    }, [selectedCustomerId, viewStorageKey])

    useEffect(() => {
        const customerId = searchParams.get('customerId')
        const siteId = searchParams.get('siteId')
        if (!customerId || !customers.some((customer) => customer.gr_customerid.toLowerCase() === customerId.toLowerCase())) return
        const timer = window.setTimeout(() => {
            setSelectedCustomerId(customerId)
            setActiveTab('sites')
            if (siteId) {
                setExpandedSitesByCustomer((current) => ({
                    ...current,
                    [customerId]: { ...current[customerId], [siteId]: true },
                }))
            }
            const next = new URLSearchParams(searchParams)
            next.delete('customerId')
            next.delete('siteId')
            setSearchParams(next, { replace: true })
            window.setTimeout(() => sitesHeadingRef.current?.focus(), 0)
        }, 0)
        return () => window.clearTimeout(timer)
    }, [customers, searchParams, setSearchParams])

    const allCustomers = customers
    const allSites = sites

    const customerOptions = useMemo(() => {
        return [...allCustomers]
            .sort((a, b) => a.gr_name.localeCompare(b.gr_name))
            .map((customer) => ({ value: customer.gr_customerid, label: customer.gr_name }))
    }, [allCustomers])

    const selectedCustomer = allCustomers.find((customer) => customer.gr_customerid === selectedCustomerId)
    useEffect(() => {
        if (!viewStorageKey || isLoading || loadError || !selectedCustomerId || selectedCustomer) return
        saveCustomerDashboardSelection(viewStorageKey, '')
    }, [isLoading, loadError, selectedCustomer, selectedCustomerId, viewStorageKey])
    const poRecipients = usePurchaseOrderRecipients(selectedCustomer?.gr_customerid)
    const customerSites = useMemo(() => {
        if (!selectedCustomerId) return []
        const direct = allSites.filter((site) => hasCustomer(site, selectedCustomerId))
        const seen = new Set(direct.map((site) => site.gr_siteid.toLowerCase()))
        const fallbackFromJobs: Site[] = []
        const fallbackFromEquipment: Site[] = []

        for (const item of operationalJobs) {
            const site = item.gr_Site
            if (site && hasCustomer(site, selectedCustomerId) && !seen.has(site.gr_siteid.toLowerCase())) {
                fallbackFromJobs.push({ ...site, gr_address: site.gr_address ?? '' })
                seen.add(site.gr_siteid.toLowerCase())
            }
        }
        for (const item of equipment) {
            const site = item.gr_Site
            if (site && hasCustomer(site, selectedCustomerId) && !seen.has(site.gr_siteid.toLowerCase())) {
                fallbackFromEquipment.push({ ...site, gr_address: site.gr_address ?? '' })
                seen.add(site.gr_siteid.toLowerCase())
            }
        }

        return [...direct, ...fallbackFromJobs, ...fallbackFromEquipment].sort((a, b) => a.gr_name.localeCompare(b.gr_name))
    }, [allSites, equipment, operationalJobs, selectedCustomerId])
    const persistedCustomerSiteIds = customerSites
        .filter((site) => !site.gr_siteid.startsWith('prototype-site-'))
        .map((site) => site.gr_siteid)
    const siteChecks = useSiteChecks(readOnly ? [] : persistedCustomerSiteIds)
    const siteCheckDashboard = buildSiteCheckDashboardProjection({
        schedules: siteChecks.schedules,
        siteChecks: siteChecks.siteChecks,
        jobs: siteChecks.jobs,
        today: currentNewZealandDateOnly(),
    })
    const siteCheckEnabledSiteIds = siteChecks.schedules
        .filter((schedule) => schedule.gr_enabled)
        .map((schedule) => schedule._gr_site_value)
    const siteCheckBySite = new Map(siteCheckDashboard.items.map((item) => [item.siteId, item]))
    const visibleCustomerSites = customerSites
    const customerContacts: CustomerContact[] = [
        ...(selectedCustomer?.gr_accountscontact ? [{
            id: `prototype-accounts-${selectedCustomerId}`,
            name: selectedCustomer.gr_accountscontact,
            phone: selectedCustomer.gr_accountsphone || undefined,
            email: selectedCustomer.gr_accountsemail || undefined,
            role: 'Accounts',
            siteIds: [],
            isPrimary: true,
        }] : []),
        ...customerContactsFromSiteLinks(siteContacts, new Set(customerSites.map((site) => site.gr_siteid))),
        ...poRecipients.recipients.flatMap((recipient) => recipient.gr_Contact ? [{
            id: recipient.gr_Contact.gr_contactid,
            name: recipient.gr_Contact.gr_name,
            phone: recipient.gr_Contact.gr_phone ?? undefined,
            email: recipient.gr_Contact.gr_email ?? undefined,
            siteIds: recipient._gr_site_value ? [recipient._gr_site_value] : [],
        }] : []),
    ].filter((contact, index, all) => all.findIndex((candidate) => candidate.id.toLowerCase() === contact.id.toLowerCase()) === index)
    const customerEquipment = useMemo(() => equipment.filter((item) =>
        item.gr_Site?.gr_Customer?.gr_customerid === selectedCustomerId,
    ), [equipment, selectedCustomerId])
    const today = currentNewZealandDateOnly()
    const maintenanceByEquipment = useMemo(() => new Map(customerEquipment.map((item) => {
        const plans = resolveEffectiveServicePlans(servicePlans.filter((plan) =>
            plan._gr_equipment_value?.toLowerCase() === item.gr_equipmentid.toLowerCase(),
        ), item, operationalJobs)
        const forecast = calculateEquipmentUsageForecast(item, operationalJobs)
        return [item.gr_equipmentid, {
            plans,
            primary: calculatePrimaryForecastAdjustedService(plans, item, forecast, today),
        }] as const
    })), [customerEquipment, operationalJobs, servicePlans, today])
    const selectedCustomerSiteState = expandedSitesByCustomer[selectedCustomerId] ?? {}
    const siteIsExpanded = (siteId: string) => selectedCustomerSiteState[siteId] ?? false
    const setSiteExpanded = (siteId: string, expanded: boolean) => {
        if (!selectedCustomerId) return
        setExpandedSitesByCustomer((current) => ({
            ...current,
            [selectedCustomerId]: {
                ...current[selectedCustomerId],
                [siteId]: expanded,
            },
        }))
    }
    const setAllSitesExpanded = (expanded: boolean) => {
        if (!selectedCustomerId) return
        setExpandedSitesByCustomer((current) => ({
            ...current,
            [selectedCustomerId]: Object.fromEntries(customerSites.map((site) => [site.gr_siteid, expanded])),
        }))
    }
    const initialiseCustomerSiteState = (customerId: string) => {
        if (!customerId) return
        setExpandedSitesByCustomer((current) => {
            if (current[customerId]) return current
            const nextSites = allSites.filter((site) => hasCustomer(site, customerId))
            const nextEquipment = equipment.filter((item) =>
                item.gr_Site?.gr_Customer?.gr_customerid === customerId,
            )
            const expandByDefault = nextSites.length <= CUSTOMER_DASHBOARD_AUTO_EXPAND_SITE_LIMIT
                && nextEquipment.length <= CUSTOMER_DASHBOARD_AUTO_EXPAND_EQUIPMENT_LIMIT
            return {
                ...current,
                [customerId]: Object.fromEntries(nextSites.map((site) => [site.gr_siteid, expandByDefault])),
            }
        })
    }
    const customerJobs = operationalJobs.filter((job) =>
        job.gr_Site?.gr_Customer?.gr_customerid === selectedCustomerId,
    )
    const openJobs = customerJobs.filter(isOpenJob)
    const customerQuotes = customerData.quotes
    const lastJob = [...customerJobs].sort((a, b) => b.createdon.localeCompare(a.createdon))[0]

    const maintenanceCounts = customerEquipment.filter((item) =>
        item.gr_servicingstatus === EQUIPMENT_SERVICING_STATUSES.ACTIVE).reduce((counts, item) => {
        const status = maintenanceByEquipment.get(item.gr_equipmentid)?.primary?.status ?? null
        if (status === 'Due Soon') counts.dueSoon += 1
        if (status === 'Overdue' || status === 'Due') counts.overdue += 1
        return counts
    }, { dueSoon: 0, overdue: 0 })
    const roadComplianceCounts = customerEquipment.filter(isRoadRegistered).reduce((counts, item) => {
        const status = getWofDueStatus(true, item.gr_currentwofexpiry)
        if (status === 'expired') counts.expired += 1
        else if (status === 'due-soon') counts.dueSoon += 1
        else if (status === 'current') counts.current += 1
        return counts
    }, { current: 0, dueSoon: 0, expired: 0 })

    const summaryMetrics: MetricStripItem[] = [
        { label: 'Sites', value: customerSites.length },
        { label: 'Equipment', value: customerEquipment.length },
        { label: 'Open Jobs', value: openJobs.length },
        ...(!readOnly ? [{
            label: 'Checks Up to date',
            value: siteCheckDashboard.summary['up-to-date'],
        }, {
            label: 'Checks Due',
            value: siteCheckDashboard.summary.due,
            tone: 'warning' as const,
        }, {
            label: 'Checks Overdue',
            value: siteCheckDashboard.summary.overdue,
            tone: 'danger' as const,
        }, {
            label: 'Checks In progress',
            value: siteCheckDashboard.summary['in-progress'],
        },
        { label: 'Services Due Soon', value: maintenanceCounts.dueSoon, tone: 'warning' as const },
        { label: 'Overdue Services', value: maintenanceCounts.overdue, tone: 'danger' as const }] : []),
        { label: 'WOF Current', value: roadComplianceCounts.current },
        { label: 'WOF Due Soon', value: roadComplianceCounts.dueSoon, tone: 'warning' },
        { label: 'WOF Expired', value: roadComplianceCounts.expired, tone: 'danger' },
        { label: 'Last Job Date', value: lastJob ? dateFormatter.format(new Date(lastJob.createdon)) : '-' },
    ]

    const equipmentForSite = (site: Site) => {
        const sort = equipmentSortBySite[site.gr_siteid] ?? DEFAULT_SITE_EQUIPMENT_SORT
        return customerEquipment
            .filter((item) => item.gr_Site?.gr_siteid === site.gr_siteid)
            .sort((left, right) => {
                if (sort.key === 'dataStatus') {
                    const plansFor = (item: Equipment) => servicePlans.filter((plan) =>
                        plan._gr_equipment_value?.toLowerCase() === item.gr_equipmentid.toLowerCase(),
                    )
                    return compareEquipmentDataQuality(left, plansFor(left), right, plansFor(right), sort.direction)
                }
                const leftValue = sort.key === 'fleet' ? left.gr_fleet : left.gr_currentwofexpiry
                const rightValue = sort.key === 'fleet' ? right.gr_fleet : right.gr_currentwofexpiry
                const leftEmpty = !leftValue
                const rightEmpty = !rightValue
                if (leftEmpty !== rightEmpty) return leftEmpty ? 1 : -1
                if (leftEmpty && rightEmpty) return 0
                const comparison = sort.key === 'fleet'
                    ? leftValue!.localeCompare(rightValue!, undefined, { numeric: true, sensitivity: 'base' })
                    : leftValue!.localeCompare(rightValue!)
                return comparison * (sort.direction === 'asc' ? 1 : -1)
            })
    }

    const changeEquipmentSort = (siteId: string, key: SiteEquipmentSortKey) => {
        setEquipmentSortBySite((current) => {
            const existing = current[siteId] ?? DEFAULT_SITE_EQUIPMENT_SORT
            return {
                ...current,
                [siteId]: {
                    key,
                    direction: existing.key === key && existing.direction === 'asc' ? 'desc' : 'asc',
                },
            }
        })
    }

    const exportSiteEquipmentCsv = (site: Site, siteEquipment: readonly Equipment[]) => {
        if (!selectedCustomer) return
        const blob = new Blob([customerSiteEquipmentCsvText(siteEquipment)], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = customerSiteEquipmentCsvFilename(selectedCustomer.gr_name, site.gr_name, today)
        link.click()
        URL.revokeObjectURL(url)
        setSiteSuccess(`${siteEquipment.length} Equipment record${siteEquipment.length === 1 ? '' : 's'} exported for ${site.gr_name}.`)
    }

    const initialJobValuesForEquipment = (record: Equipment): JobCreateInitialValues => ({
        equipmentId: record.gr_equipmentid,
        siteId: record.gr_Site?.gr_siteid ?? '',
        customerId: record.gr_Site?.gr_Customer?.gr_customerid ?? selectedCustomerId,
    })

    const createCustomerJob = useCallback((input: Parameters<typeof createJob>[0]) => createJob(
        buildCustomerCoordinatedJobInput(
            input,
            serviceCoordination.context?.branch.value,
            SERVICE_COORDINATION_BRANCH_ENABLED,
        ),
    ), [createJob, serviceCoordination.context?.branch.value])

    const openJobCreate = async (initialValues: JobCreateInitialValues) => {
        setPendingJobCreateInitialValues(initialValues)
        setJobCreatePreparationError('')
        try {
            const referenceData = await prepareJobReferenceData()
            const selectedEquipment = initialValues.equipmentId
                ? referenceData.equipment.find((record) =>
                    record.gr_equipmentid.toLowerCase() === initialValues.equipmentId?.toLowerCase())
                : undefined
            const siteId = selectedEquipment?.gr_Site?.gr_siteid ?? initialValues.siteId ?? ''
            const customerId = selectedEquipment?.gr_Site?.gr_Customer?.gr_customerid
                ?? initialValues.customerId
                ?? ''
            const contactsForSite = referenceData.siteContacts.filter((siteContact) =>
                siteContact.gr_Site?.gr_siteid.toLowerCase() === siteId.toLowerCase())
            const contactId = initialValues.contactId
                ?? (contactsForSite.length === 1 ? contactsForSite[0].gr_Contact?.gr_contactid : '')

            setEditingEquipment(null)
            setCreatingJobInitialValues({
                ...initialValues,
                equipmentId: selectedEquipment?.gr_equipmentid ?? initialValues.equipmentId,
                siteId,
                customerId,
                contactId,
            })
            setPendingJobCreateInitialValues(null)
        } catch (error) {
            setJobCreatePreparationError(error instanceof Error
                ? error.message
                : 'Job details could not be prepared.')
        }
    }

    const customerDrawerInitialValue = selectedCustomer ? {
        name: selectedCustomer.gr_name,
        accountsContact: selectedCustomer.gr_accountscontact ?? '',
        accountsPhone: selectedCustomer.gr_accountsphone ?? '',
        accountsEmail: selectedCustomer.gr_accountsemail ?? '',
        purchaseOrderRequirements: selectedCustomer.gr_purchaseorderrequirements ?? '',
        notes: selectedCustomer.gr_customernotes ?? '',
        sites: customerSites.map((site) => ({
            id: site.gr_siteid,
            name: site.gr_name,
            address: site.gr_address,
        })),
    } : undefined

    const saveCustomerDraft = async (draft: CustomerDraft) => {
        if (customerDrawerMode === 'create') {
            const customer = await createDashboardCustomer(draft)
            const createdSites = await Promise.all(draft.sites.map((site) => createDashboardSite({
                customerId: customer.gr_customerid,
                name: site.name,
                address: site.address,
            }, customer)))
            setExpandedSitesByCustomer((current) => ({
                ...current,
                [customer.gr_customerid]: Object.fromEntries(createdSites.map((site) => [site.gr_siteid, true])),
            }))
            setSelectedCustomerId(customer.gr_customerid)
            setActiveTab('sites')
            setCustomerDrawerMode(null)
            return {
                ...draft,
                sites: createdSites.map((site) => ({ id: site.gr_siteid, name: site.gr_name, address: site.gr_address ?? '' })),
            }
        } else if (selectedCustomer) {
            const existingSites = new Map(sites.map((site) => [site.gr_siteid, site]))
            const siteUpdates = draft.sites
                .filter((site) => existingSites.has(site.id))
                .filter((site) => {
                    const current = existingSites.get(site.id)!
                    return site.name.trim() !== current.gr_name.trim()
                        || site.address.trim() !== (current.gr_address ?? '').trim()
                })
                .map((site) => ({
                    siteId: site.id,
                    input: { name: site.name, address: site.address },
                }))
            const newSiteDrafts = draft.sites.filter((site) => site.id.startsWith('prototype-site-'))
            const [savedCustomer, , createdSites] = await Promise.all([
                updateDashboardCustomer(selectedCustomer.gr_customerid, draft),
                updateSites(siteUpdates),
                Promise.all(newSiteDrafts.map((site) => createDashboardSite({
                    customerId: selectedCustomer.gr_customerid,
                    name: site.name,
                    address: site.address,
                }, selectedCustomer))),
            ])
            const createdSitesByPrototypeId = new Map(newSiteDrafts.map((site, index) => [site.id, createdSites[index]]))
            const persistedDraft = {
                ...draft,
                name: savedCustomer.gr_name,
                accountsContact: savedCustomer.gr_accountscontact ?? '',
                accountsPhone: savedCustomer.gr_accountsphone ?? '',
                accountsEmail: savedCustomer.gr_accountsemail ?? '',
                purchaseOrderRequirements: savedCustomer.gr_purchaseorderrequirements ?? '',
                notes: savedCustomer.gr_customernotes ?? '',
                sites: draft.sites.map((site) => {
                    const created = createdSitesByPrototypeId.get(site.id)
                    return created ? {
                        ...site,
                        id: created.gr_siteid,
                        name: created.gr_name,
                        address: created.gr_address ?? '',
                    } : site
                }),
            }
            if (createdSites.length > 0) {
                setExpandedSitesByCustomer((current) => ({
                    ...current,
                    [selectedCustomer.gr_customerid]: {
                        ...current[selectedCustomer.gr_customerid],
                        ...Object.fromEntries(createdSites.map((site) => [site.gr_siteid, true])),
                    },
                }))
            }
            return persistedDraft
        }
        throw new Error('Select a Customer before saving Site changes.')
    }

    return <main className="customer-dashboard-page">
        <PageHeader
            eyebrow="Customers"
            title="Customer Dashboard"
            subtitle="Manage customer sites, equipment, jobs, and service activity from one workspace."
            actions={<div className="customer-dashboard-header-actions">
                {canCreateRestricted ? <CustomerRelationshipPicker
                    id="customer-dashboard-customer"
                    autoFocus
                    query={relationshipQuery}
                    selectedId={selectedCustomer?.gr_customerid ?? ''}
                    options={customerOptions.map((option) => ({ id: option.value, label: option.label }))}
                    onQueryChange={setRelationshipQuery}
                    onClearSelection={() => {
                        setRelationshipQuery('')
                        setSelectedCustomerId('')
                    }}
                    onSelect={(customerId) => {
                        initialiseCustomerSiteState(customerId)
                        setSelectedCustomerId(customerId)
                        setActiveTab('sites')
                        setSiteSuccess('')
                    }}
                    createDescription="Create a Customer and its first Site. Saved records remain if you leave this screen."
                    onCreateCustomerAndSite={async (input) => {
                        const name = input.customerName.trim().toLowerCase()
                        const customer = allCustomers.find((item) => item.gr_name.trim().toLowerCase() === name)
                            ?? (retainedCreatedCustomer.current?.gr_name.trim().toLowerCase() === name ? retainedCreatedCustomer.current : null)
                            ?? await createDashboardCustomer({ name: input.customerName })
                        retainedCreatedCustomer.current = customer
                        await createDashboardSite({ customerId: customer.gr_customerid, name: input.siteName, address: input.address }, customer)
                        setSelectedCustomerId(customer.gr_customerid)
                        setRelationshipQuery('')
                        retainedCreatedCustomer.current = null
                        setSiteSuccess('Customer and Site saved.')
                    }}
                /> : <SearchableSelect
                    id="customer-dashboard-customer"
                    label="Customer"
                    value={selectedCustomer?.gr_customerid ?? ''}
                    options={customerOptions}
                    onChange={(customerId) => { initialiseCustomerSiteState(customerId); setSelectedCustomerId(customerId); setActiveTab('sites'); setSiteSuccess('') }}
                    autoFocus
                    placeholder="Select a customer"
                    searchPlaceholder="Search customers"
                    emptyLabel="No matching customers"
                />}
                {readOnly && !canCreateRestricted
                    ? <span className="customer-dashboard-read-only">Read only</span>
                    : !readOnly && <button className="page-header-primary-action" type="button" onClick={() => setCustomerDrawerMode('create')}>+ Create Customer</button>}
            </div>}
        />

        {isLoading ? <section className="customer-dashboard-state">Loading customer data...</section> : loadError ? (
            <section className="customer-dashboard-state error">
                <div><strong>Customer dashboard could not be loaded.</strong><p>{loadError}</p></div>
                <button type="button" onClick={() => void Promise.all([reload(), customerData.refetch()])}>Try again</button>
            </section>
        ) : !selectedCustomer ? (
            <section className="customer-dashboard-empty">
                <strong>Select a Customer</strong>
                <p>Choose a customer above to view sites, equipment, jobs, and the dashboard foundation for future service history and reporting.</p>
            </section>
        ) : <>
            {(bulkImportSuccess || siteSuccess || transferSuccess) && <div className="customer-dashboard-success" role="status">{transferSuccess || siteSuccess || bulkImportSuccess}</div>}
            <section className="customer-dashboard-header">
                <div>
                    <span>Customer account</span>
                    <h2>{selectedCustomer.gr_name}</h2>
                </div>
                {!readOnly && <div className="customer-dashboard-actions">
                    <button type="button" onClick={() => { setCustomerDrawerInitialTab('info'); setCustomerDrawerMode('edit') }}>Edit Customer</button>
                </div>}
            </section>
            <MetricStrip items={summaryMetrics} ariaLabel="Customer summary" />

            <nav className="customer-dashboard-tabs" aria-label="Customer sections" role="tablist">
                <button type="button" role="tab" aria-selected={activeTab === 'sites'} className={activeTab === 'sites' ? 'active' : ''} onClick={() => setActiveTab('sites')}>Sites <span>{customerSites.length}</span></button>
                <button type="button" role="tab" aria-selected={activeTab === 'servicing'} className={activeTab === 'servicing' ? 'active' : ''} onClick={() => setActiveTab('servicing')}>Servicing <span>{customerEquipment.length}</span></button>
                <button type="button" role="tab" aria-selected={activeTab === 'jobs'} className={activeTab === 'jobs' ? 'active' : ''} onClick={() => setActiveTab('jobs')}>Jobs <span>{customerJobs.length}</span></button>
                {access.canViewQuotes && <button type="button" role="tab" aria-selected={activeTab === 'quotes'} className={activeTab === 'quotes' ? 'active' : ''} onClick={() => setActiveTab('quotes')}>Quotes <span>{customerQuotes.length}</span></button>}
                <button type="button" role="tab" aria-selected={activeTab === 'contacts'} className={activeTab === 'contacts' ? 'active' : ''} onClick={() => setActiveTab('contacts')}>Contacts <span>{customerContacts.length}</span></button>
                <button type="button" role="tab" aria-selected={activeTab === 'info'} className={activeTab === 'info' ? 'active' : ''} onClick={() => setActiveTab('info')}>Info</button>
            </nav>

            {activeTab === 'sites' ? <section className="customer-dashboard-content" role="tabpanel">
                <div className="customer-section-heading">
                    <div>
                        <span>Current section</span>
                        <h3 ref={sitesHeadingRef} tabIndex={-1}>Sites and Equipment</h3>
                    </div>
                    <div className="customer-site-expand-actions">
                        {customerSites.length > 1 && <>
                            <button type="button" onClick={() => setAllSitesExpanded(true)}>Expand all</button>
                            <button type="button" onClick={() => setAllSitesExpanded(false)}>Collapse all</button>
                        </>}
                        <small>Future sections: Overview, Jobs, Service History, Contacts, Documents, Audit Reporting</small>
                    </div>
                </div>

                {!readOnly && <div className="customer-site-check-feedback" aria-live="polite">
                    {siteChecks.isLoading
                        ? 'Loading Site Check status…'
                        : siteChecks.loadError
                            ? `Site Check status is unavailable. ${siteChecks.loadError}`
                            : siteCheckDashboard.invalidCount > 0
                                    ? `${siteCheckDashboard.invalidCount} enabled Site Check Schedule${siteCheckDashboard.invalidCount === 1 ? ' is' : 's are'} incomplete and excluded from the summary.`
                                    : ''}
                </div>}

                {customerSites.length === 0 ? <div className="customer-dashboard-empty compact">No sites have been recorded for this customer yet.</div>
                    : visibleCustomerSites.map((site) => {
                    const rows = equipmentForSite(site)
                    const equipmentSort = equipmentSortBySite[site.gr_siteid] ?? DEFAULT_SITE_EQUIPMENT_SORT
                    const expanded = siteIsExpanded(site.gr_siteid)
                    const equipmentRegionId = `customer-site-equipment-${site.gr_siteid}`
                    const siteCheck = siteCheckBySite.get(site.gr_siteid.toLowerCase())
                    const frequency = SITE_CHECK_FREQUENCY_OPTIONS.find(
                        (option) => option.value === siteCheck?.schedule.gr_frequency,
                    )?.label
                    const technician = siteCheck?.activeSiteCheck
                        ? mechanics.find((item) =>
                            item.gr_mechanicid.toLowerCase()
                            === siteCheck.activeSiteCheck?._gr_assignedtechnician_value.toLowerCase())
                        : undefined
                    return <article className="customer-site-card" key={site.gr_siteid}>
                        <header onClick={() => setSiteExpanded(site.gr_siteid, !expanded)}>
                            <button
                                type="button"
                                className="customer-site-header-toggle"
                                aria-expanded={expanded}
                                aria-controls={equipmentRegionId}
                                onClick={(event) => {
                                    event.stopPropagation()
                                    setSiteExpanded(site.gr_siteid, !expanded)
                                }}
                            >
                                <span className="customer-site-chevron" aria-hidden="true">
                                    <svg viewBox="0 0 20 20"><path d="m7 4 6 6-6 6" /></svg>
                                </span>
                                <span className="customer-site-heading"><span><strong>{site.gr_name || 'Unnamed Site'}</strong><small>{site.gr_address || 'No address recorded'}</small></span></span>
                                <span className="customer-site-header-summary">
                                    <span className="customer-site-greentree-summary">
                                        <small>GreenTree account</small>
                                        <strong>{site.gr_greentreecustomername || 'Not mapped'}</strong>
                                    </span>
                                    {siteCheck?.schedule.gr_enabled && <span className="customer-site-check-summary" data-state={siteCheck.state}>
                                        <small>Site Check</small>
                                        <strong>{siteCheck.state === 'in-progress'
                                            ? `${siteCheck.progress?.completed ?? 0}/${siteCheck.progress?.total ?? 0} complete`
                                            : siteCheck.state === 'invalid'
                                                ? 'Schedule incomplete'
                                                : siteCheck.state.replaceAll('-', ' ')}</strong>
                                        <small>{siteCheck.state === 'in-progress'
                                            ? `${technician?.gr_name ?? 'Technician unavailable'} · ${siteCheck.progress?.remaining ?? 0} remaining`
                                            : `${frequency ?? 'Frequency unavailable'} · ${formatWofDateOnly(siteCheck.schedule.gr_nextduedate) || 'No due date'}`}</small>
                                    </span>}
                                    <span>{rows.length} Equipment</span>
                                </span>
                            </button>
                            <div className="customer-site-meta" onClick={(event) => event.stopPropagation()}>
                                {access.canMoveEquipment && <button
                                    type="button"
                                    disabled={site.gr_siteid.startsWith('prototype-site-') || selectedCustomer.gr_customerid.startsWith('prototype-customer-')}
                                    title={site.gr_siteid.startsWith('prototype-site-') ? 'Save this Site to Dataverse before transferring Equipment.' : `Transfer existing Equipment to ${site.gr_name}`}
                                    onClick={() => {
                                        clearSaveError()
                                        setTransferSuccess('')
                                        setTransferSite(site)
                                    }}
                                >
                                    Transfer Equipment
                                </button>}
                                <button
                                    type="button"
                                    disabled={rows.length === 0}
                                    title={rows.length ? `Export all Equipment assigned to ${site.gr_name}` : 'No Equipment to export at this Site'}
                                    onClick={() => exportSiteEquipmentCsv(site, rows)}
                                >
                                    Export CSV
                                </button>
                                {!readOnly && <button
                                    type="button"
                                    disabled={site.gr_siteid.startsWith('prototype-site-') || selectedCustomer.gr_customerid.startsWith('prototype-customer-')}
                                    title={site.gr_siteid.startsWith('prototype-site-') ? 'Save this Site to Dataverse before creating Equipment.' : 'Create Equipment at this Site'}
                                    onClick={() => {
                                        clearSaveError()
                                        setSiteExpanded(site.gr_siteid, true)
                                        setCreatingEquipmentInitialValues({
                                            customerId: selectedCustomer.gr_customerid,
                                            customerName: selectedCustomer.gr_name,
                                            siteId: site.gr_siteid,
                                            siteName: site.gr_name,
                                            maintenanceProfile: site.gr_defaultmaintenanceprofile ?? MAINTENANCE_PROFILES.STANDARD,
                                        })
                                    }}
                                >
                                    New Equipment
                                </button>}
                                {!readOnly && !site.gr_siteid.startsWith('prototype-site-')
                                    && !selectedCustomer.gr_customerid.startsWith('prototype-customer-')
                                    && <PageSettingsButton
                                        ref={(element) => {
                                            siteSettingsTriggerRefs.current[site.gr_siteid] = element
                                        }}
                                        title="Site settings"
                                        ariaLabel={`Site settings for ${site.gr_name}`}
                                        onClick={() => {
                                            clearSaveError()
                                            setSiteSuccess('')
                                            setSiteSettingsSite(site)
                                        }}
                                    />}
                            </div>
                        </header>
                        <div className="customer-equipment-table-wrap" id={equipmentRegionId} hidden={!expanded}>
                            <table className="customer-equipment-table">
                                <thead><tr>
                                    <th aria-sort={equipmentSort.key === 'fleet' ? (equipmentSort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
                                        <button type="button" className="customer-equipment-sort" onClick={() => changeEquipmentSort(site.gr_siteid, 'fleet')}>Fleet Number <span aria-hidden="true">{equipmentSort.key === 'fleet' ? (equipmentSort.direction === 'asc' ? '↑' : '↓') : ''}</span></button>
                                    </th>
                                    <th>Make</th><th>Model</th><th>Registration</th>
                                    <th aria-sort={equipmentSort.key === 'wofExpiry' ? (equipmentSort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
                                        <button type="button" className="customer-equipment-sort" onClick={() => changeEquipmentSort(site.gr_siteid, 'wofExpiry')}>WOF Expiry <span aria-hidden="true">{equipmentSort.key === 'wofExpiry' ? (equipmentSort.direction === 'asc' ? '↑' : '↓') : ''}</span></button>
                                    </th>
                                    <th>Last Known Hour Meter</th>{!readOnly && <><th>Next Service</th><th>Maintenance Status</th>
                                    <th className="customer-equipment-data-quality-heading" aria-sort={equipmentSort.key === 'dataStatus' ? (equipmentSort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
                                        <button type="button" className="customer-equipment-sort" onClick={() => changeEquipmentSort(site.gr_siteid, 'dataStatus')} aria-label="Sort by Data status">
                                            <span className="customer-visually-hidden">Data status</span>
                                            <span aria-hidden="true">{equipmentSort.key === 'dataStatus' ? (equipmentSort.direction === 'asc' ? '↑' : '↓') : '↕'}</span>
                                        </button>
                                    </th></>}
                                </tr></thead>
                                <tbody>
                                    {rows.length === 0 ? <tr><td colSpan={readOnly ? 6 : 9}>No equipment recorded for this site.</td></tr> : rows.map((item) => {
                                        const maintenance = maintenanceByEquipment.get(item.gr_equipmentid)
                                        const plans = maintenance?.plans ?? []
                                        const primary = maintenance?.primary?.plan ?? null
                                        const remaining = primary ? calculateHoursRemaining(item.gr_currenthourmeter ?? 0, primary.gr_nextduehours) : null
                                        const status = maintenance?.primary?.status ?? null
                                        const serviceLabel = primary ? SERVICE_TYPE_OPTIONS.find((option) => option.value === primary.gr_servicetype)?.label : null
                                        return <tr key={item.gr_equipmentid} tabIndex={readOnly ? undefined : 0} onClick={readOnly ? undefined : () => { clearSaveError(); void openEquipment(item) }} onKeyDown={readOnly ? undefined : (event) => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault()
                                                clearSaveError()
                                                void openEquipment(item)
                                            }
                                        }}>
                                            <td><strong>{display(item.gr_fleet)}</strong></td>
                                            <td>{display(item.gr_make)}</td>
                                            <td>{display(item.gr_model)}</td>
                                            <td>{display(item.gr_registrationnumber)}</td>
                                            <td>{display(formatWofDateOnly(item.gr_currentwofexpiry))}</td>
                                            <td>{display(item.gr_currenthourmeter)}
                                                {item.gr_currenthourmeterrecordeddate && <small>Recorded {formatWofDateOnly(item.gr_currenthourmeterrecordeddate)}</small>}
                                            </td>
                                            {!readOnly && <><td>{primary ? `${serviceLabel} @ ${primary.gr_nextduehours}` : 'Not Configured'}{remaining != null && <small>{Math.abs(remaining)} hrs {remaining < 0 ? 'overdue' : 'remaining'}</small>}</td>
                                            <td><span className={`customer-maintenance-status status-${status?.toLowerCase().replace(' ', '-') ?? 'unknown'}`}>{status ?? 'Unknown'}</span></td>
                                            <td className="customer-equipment-data-quality"><EquipmentDataQualityIndicator equipment={item} servicePlans={plans} /></td></>}
                                        </tr>
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </article>
                })}
            </section> : activeTab === 'servicing' ? <CustomerServicingTab
                key={selectedCustomer.gr_customerid}
                customerName={selectedCustomer.gr_name}
                equipment={customerEquipment}
                maintenanceByEquipment={maintenanceByEquipment}
                canManage={access.canEditEquipmentDetails}
                canManageProfiles={access.canEditEquipment}
                isSaving={isSaving}
                onOpenEquipment={!readOnly ? (record) => { clearSaveError(); void openEquipment(record) } : undefined}
                onUpdateStatuses={updateEquipmentServicingStatuses}
                onUpdateProfiles={updateEquipmentMaintenanceProfiles}
            /> : activeTab === 'jobs' ? <CustomerJobsTab
                customerName={selectedCustomer.gr_name}
                jobs={customerJobs}
                isLoading={isJobsLoading}
                error={jobsLoadError}
                readOnly={readOnly}
                onOpenJob={(job) => { void openDashboardJob(job) }}
            /> : activeTab === 'quotes' ? <CustomerQuotesTab
                quotes={customerQuotes}
                sites={customerSites}
                isLoading={customerData.quotesLoading}
                error={customerData.quotesError}
                readOnly={readOnly && !access.canEditQuotes}
                onOpenQuote={(quote) => quoteEditor.openQuote(quote.gr_quoteid)}
            /> : activeTab === 'contacts' ? <section className="customer-contacts-panel" role="tabpanel">
                <header>
                    <div><span>Customer contacts</span><h3>Contacts</h3></div>
                    <button type="button" disabled title="Contact editing will be added in a future prototype iteration.">+ Add Contact</button>
                </header>
                {customerContacts.length === 0 ? <div className="customer-contacts-empty">
                    <strong>No contacts have been added for this Customer.</strong>
                    <p>Customer-wide and Site-linked contacts will appear here.</p>
                    <button type="button" disabled>Add Contact</button>
                </div> : <div className="customer-contact-list">
                    {customerContacts.map((contact) => {
                        const linkedSites = contact.siteIds
                            .map((siteId) => customerSites.find((site) => site.gr_siteid === siteId))
                            .filter((site): site is Site => Boolean(site))
                        const visibleSites = linkedSites.slice(0, 3)
                        const additionalSiteCount = linkedSites.length - visibleSites.length
                        return <article key={contact.id}>
                            <div className="customer-contact-identity">
                                <div><strong>{contact.name}</strong>{contact.isPrimary && <span>Primary</span>}</div>
                                {contact.role && <small>{contact.role}</small>}
                            </div>
                            <div className="customer-contact-details">
                                {contact.phone && <span>{contact.phone}</span>}
                                {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
                                {!contact.phone && !contact.email && <span className="muted">No contact details recorded</span>}
                            </div>
                            <div className="customer-contact-sites">
                                {linkedSites.length === 0 ? <span className="customer-wide">Customer-wide</span> : <>
                                    {visibleSites.map((site) => <span key={site.gr_siteid}>{site.gr_name || 'Unnamed Site'}</span>)}
                                    {additionalSiteCount > 0 && <span>+{additionalSiteCount} more</span>}
                                </>}
                            </div>
                        </article>
                    })}
                </div>}
            </section> : <section className="customer-info-panel" role="tabpanel">
                <header>
                    <div><span>Customer information</span><h3>{selectedCustomer.gr_name}</h3></div>
                    {!readOnly && <button type="button" onClick={() => { setCustomerDrawerInitialTab('info'); setCustomerDrawerMode('edit') }}>Edit information</button>}
                </header>
                <dl className="customer-info-summary">
                    <div><dt>Name</dt><dd>{selectedCustomer.gr_name}</dd></div>
                    <div><dt>Accounts Contact</dt><dd>{selectedCustomer.gr_accountscontact || 'Not recorded'}</dd></div>
                    <div><dt>Accounts Phone</dt><dd>{selectedCustomer.gr_accountsphone || 'Not recorded'}</dd></div>
                    <div><dt>Accounts Email</dt><dd>{selectedCustomer.gr_accountsemail || 'Not recorded'}</dd></div>
                    <div><dt>Purchase Order Requirements</dt><dd>{selectedCustomer.gr_purchaseorderrequirements || 'Not recorded'}</dd></div>
                    <div><dt>Site Count</dt><dd>{customerSites.length} {customerSites.length === 1 ? 'Site' : 'Sites'}</dd></div>
                    <div><dt>Contact Count</dt><dd>{customerContacts.length} {customerContacts.length === 1 ? 'Contact' : 'Contacts'}</dd></div>
                </dl>
                <div className="customer-info-notes">
                    <div className="customer-section-heading"><div><span>Long-term information</span><h3>Customer Notes</h3></div></div>
                    <p>{selectedCustomer.gr_customernotes || 'No Customer notes have been recorded.'}</p>
                </div>
            </section>}
        </>}

        {!readOnly && currentEditingEquipment && <EquipmentDrawer
            mode="edit"
            equipment={currentEditingEquipment}
            equipmentList={equipment}
            onLoadServicePlans={loadEquipmentServicePlans}
            customers={customers}
            sites={sites}
            jobs={visibleEquipmentJobs}
            isJobHistoryLoading={equipmentJobHistory.isLoading}
            jobHistoryError={equipmentJobHistory.error}
            onRetryJobHistory={() => { void equipmentJobHistory.refetch().catch(() => undefined) }}
            isSaving={isSaving}
            saveError={saveError}
            siteCheckEnabledSiteIds={siteCheckEnabledSiteIds}
            onSearchCustomers={searchCustomersForEditor}
            onLoadCustomerSites={loadCustomerSitesForEditor}
            onClose={() => {
                setEditingEquipment(null)
            }}
            onSave={async (input) => { const updated = await updateEquipment(currentEditingEquipment, input); setEditingEquipment(updated) }}
            onSaveMaintenanceHistory={async (plans, input) => { const updated = await saveEquipmentMaintenanceHistory(currentEditingEquipment, plans, input); setEditingEquipment(updated.equipment) }}
            onCreateJob={(record) => { void openJobCreate(initialJobValuesForEquipment(record)) }}
            onOpenJob={(job) => { void openEquipmentHistoryJob(job) }}
            onDelete={async () => { await deleteEquipment(currentEditingEquipment.gr_equipmentid); setEditingEquipment(null) }}
        />}

        {!readOnly && pendingJobCreateInitialValues && <div className="equipment-job-load-overlay" role={jobCreatePreparationError ? 'alert' : 'status'}>
            <section>
                <strong>{jobCreatePreparationError ? 'New Job could not be prepared' : 'Preparing New Job…'}</strong>
                <p>{jobCreatePreparationError || 'Loading the selected Equipment, Customer, Site, and Contact.'}</p>
                <div>
                    {jobCreatePreparationError && <button type="button" onClick={() => void openJobCreate(pendingJobCreateInitialValues)}>Try again</button>}
                    <button type="button" onClick={() => { setPendingJobCreateInitialValues(null); setJobCreatePreparationError('') }}>Cancel</button>
                </div>
            </section>
        </div>}

        {!readOnly && creatingEquipmentInitialValues && <EquipmentDrawer
            mode="create"
            initialValues={creatingEquipmentInitialValues}
            equipmentList={equipment}
            customers={customers}
            sites={sites}
            jobs={[]}
            isSaving={isSaving}
            saveError={saveError}
            siteCheckEnabledSiteIds={siteCheckEnabledSiteIds}
            onSearchCustomers={searchCustomersForEditor}
            onLoadCustomerSites={loadCustomerSitesForEditor}
            onClose={() => setCreatingEquipmentInitialValues(null)}
            onCreateCustomer={createDashboardCustomer}
            onCreateSite={createDashboardSite}
            onCreate={async (input, resolvedSite) => {
                await createDashboardEquipment(input, resolvedSite)
                setCreatingEquipmentInitialValues(null)
            }}
        />}

        {transferSite && selectedCustomer && access.canMoveEquipment && <EquipmentTransferDrawer
            key={transferSite.gr_siteid}
            customer={selectedCustomer}
            site={transferSite}
            equipment={equipment}
            busy={isSaving}
            onSearchEquipment={(query, signal) => searchEquipmentForEditor(query, {}, signal)}
            onTransfer={transferEquipment}
            onComplete={(count) => {
                setTransferSuccess(`${count} Equipment record${count === 1 ? '' : 's'} transferred to ${transferSite.gr_name}.`)
                setTransferSite(null)
            }}
            onClose={() => setTransferSite(null)}
        />}

        {!readOnly && bulkImportSite && bulkImportAllowed && selectedCustomer && <BulkEquipmentImportDrawer
            key={bulkImportSite.gr_siteid}
            user={signedInUser}
            customerId={selectedCustomer.gr_customerid}
            customerName={selectedCustomer.gr_name}
            siteId={bulkImportSite.gr_siteid}
            siteName={bulkImportSite.gr_name}
            sites={sites}
            equipment={equipment}
            onCreate={(input) => createDashboardEquipment(input, bulkImportSite)}
            onComplete={(createdCount) => {
                setBulkImportSuccess(`${createdCount} Equipment record${createdCount === 1 ? '' : 's'} added to ${bulkImportSite.gr_name}.`)
                setBulkImportSite(null)
            }}
            onClose={() => setBulkImportSite(null)}
        />}

        {!readOnly && siteSettingsSite && selectedCustomer && <SiteSettingsDrawer
            key={`${siteSettingsSite.gr_siteid}-${siteChecks.isLoading
                ? 'loading'
                : siteChecks.schedules[0]?.gr_sitecheckscheduleid ?? 'new'}`}
            site={siteSettingsSite}
            equipment={equipmentForSite(siteSettingsSite)}
            busy={isSaving || siteChecks.isSaving}
            error={saveError}
            bulkImportAllowed={bulkImportAllowed}
            siteCheckSchedule={siteChecks.schedules.find((schedule) =>
                schedule._gr_site_value.toLowerCase() === siteSettingsSite.gr_siteid.toLowerCase()
            )}
            siteCheckSelectedEquipmentIds={siteChecks.scheduleEquipment
                .filter((selection) => selection._gr_sitecheckschedule_value.toLowerCase()
                    === siteChecks.schedules.find((schedule) =>
                        schedule._gr_site_value.toLowerCase()
                        === siteSettingsSite.gr_siteid.toLowerCase()
                    )?.gr_sitecheckscheduleid.toLowerCase())
                .map((selection) => selection._gr_equipment_value)}
            siteChecksLoading={siteChecks.isLoading}
            siteChecksSaving={siteChecks.isSaving}
            siteChecksError={siteChecks.loadError || siteChecks.saveError}
            onSaveDetails={(name, address, greenTreeCustomerCode, greenTreeCustomerName) => updateSites([{
                siteId: siteSettingsSite.gr_siteid,
                input: { name, address, greenTreeCustomerCode, greenTreeCustomerName },
            }])}
            onSaveSiteChecks={async (input) => { await siteChecks.saveSchedule(input) }}
            onDetailsComplete={(name) => {
                setSiteSuccess(`${name} updated successfully.`)
            }}
            onSaveInductions={async (required, requirements) => { await updateSites([{
                siteId: siteSettingsSite.gr_siteid,
                input: {
                    name: siteSettingsSite.gr_name,
                    address: siteSettingsSite.gr_address,
                    inductionRequired: required,
                    inductionRequirements: requirements,
                },
            }]) }}
            onLoadInductionDocuments={() => loadSiteInductionDocuments(siteSettingsSite)}
            onUploadInductionDocuments={(files) => uploadSiteInductionDocuments(siteSettingsSite, files)}
            onDeleteInductionDocument={(documentId) => deleteSiteInductionDocument(siteSettingsSite, documentId)}
            onDownloadInductionDocument={(documentId) => downloadSiteInductionDocument(documentId)}
            onOpenBulkImport={() => {
                setSiteExpanded(siteSettingsSite.gr_siteid, true)
                setBulkImportSuccess('')
                setBulkImportSite(siteSettingsSite)
                setSiteSettingsSite(null)
            }}
            onClose={() => {
                const trigger = siteSettingsTriggerRefs.current[siteSettingsSite.gr_siteid]
                setSiteSettingsSite(null)
                window.setTimeout(() => trigger?.focus(), 0)
            }}
        />}

        {!readOnly && creatingJobInitialValues && <JobCreateDrawer
            mechanics={mechanics}
            mechanicsLoading={mechanicsLoading}
            mechanicsError={mechanicsError}
            onRetryMechanics={retryMechanics}
            equipmentList={jobEquipmentList}
            sites={jobSites}
            customers={jobCustomers}
            siteContacts={siteContacts}
            servicePlans={jobServicePlans}
            initialValues={creatingJobInitialValues}
            onCreateCustomer={createJobCustomer}
            onCreateSite={createJobSite}
            onCreateContact={createContactForSite}
            onCreateEquipment={createJobEquipment}
            onSearchEquipment={searchEquipmentForEditor}
            onSearchCustomers={searchCustomersForEditor}
            onLoadCustomerSites={loadCustomerSitesForEditor}
            onLoadSiteContacts={loadSiteContactsForEditor}
            onLoadEquipment={loadEquipmentForEditor}
            onLoadEquipmentServicePlans={loadEquipmentServicePlansForEditor}
            onCreateJob={createCustomerJob}
            onCreateScheduleOption={createScheduleOption}
            onClose={() => setCreatingJobInitialValues(null)}
        />}

        {!readOnly && editingJob && <JobEditDrawer
            job={editingJob}
            mechanics={mechanics}
            equipmentList={jobEquipmentList}
            sites={jobSites}
            customers={jobCustomers}
            siteContacts={siteContacts}
            servicePlans={jobServicePlans}
            onCreateCustomer={createJobCustomer}
            onCreateSite={createJobSite}
            onCreateContact={createContactForSite}
            onCreateEquipment={createJobEquipment}
            onSearchEquipment={searchEquipmentForEditor}
            onSearchCustomers={searchCustomersForEditor}
            onLoadCustomerSites={loadCustomerSitesForEditor}
            onLoadSiteContacts={loadSiteContactsForEditor}
            onLoadEquipment={loadEquipmentForEditor}
            onLoadEquipmentServicePlans={loadEquipmentServicePlansForEditor}
            onSave={updateJob}
            onDelete={deleteJob}
            scheduleOptions={scheduleOptions}
            onCreateScheduleOption={createScheduleOption}
            onUpdateScheduleOption={updateScheduleOption}
            onDeleteScheduleOption={deleteScheduleOption}
            onCreateQuote={(jobId) => { setEditingJob(null); quoteEditor.createQuote(jobId) }}
            onOpenQuote={(quoteId) => { setEditingJob(null); quoteEditor.openQuote(quoteId) }}
            onJobCardStatusChange={updateJobCardStatus}
            onCreateAssignment={createJobAssignment}
            onSendPrimary={sendPrimaryJobEmail}
            onSendAssignment={sendAssignmentJobEmail}
            onDeleteAssignment={deleteJobAssignment}
            officeUpdates={officeUpdates.filter((update) => update.jobId.toLowerCase() === editingJob.gr_jobid.toLowerCase())}
            onCreateOfficeUpdate={createJobOfficeUpdate}
            onSaveOfficeAttention={updateJobOfficeAttention}
            referenceDataStatus={referenceDataStatus}
            referenceDataError={referenceDataError}
            onPrepareReferenceData={prepareJobReferenceData}
            onLoadJobQuotes={loadJobQuotes}
            onLoadJobAssignments={loadJobAssignments}
            onRefreshJob={fetchJobForDrawer}
            onLoadJobCardDetails={fetchJobCardDetails}
            onLoadJobPhoto={fetchJobPhotoBody}
            onClose={() => setEditingJob(null)}
        />}

        {!readOnly && <JobCompletionWorkflow
            key={completionRequest?.job.gr_jobid ?? 'no-completion'}
            request={completionRequest}
            equipment={jobEquipmentList}
            jobs={operationalJobs}
            servicePlans={jobServicePlans}
            isCompleting={isCompletingJob}
            error={completionError}
            onCancel={cancelJobCompletion}
            onSetupMaintenance={setupEquipmentMaintenance}
            onCompleteStandard={completeStandardFromDashboard}
            onCompleteService={completeServiceFromDashboard}
            onCompleteWof={completeWofFromDashboard}
        />}

        {!readOnly && customerDrawerMode && <CustomerDrawer
            key={`${customerDrawerMode}-${selectedCustomerId}-${editingSiteId}`}
            mode={customerDrawerMode}
            initialTab={customerDrawerInitialTab}
            initialSiteId={editingSiteId || undefined}
            initialValue={customerDrawerMode === 'edit' ? customerDrawerInitialValue : undefined}
            onClose={() => { setCustomerDrawerMode(null); setEditingSiteId('') }}
            onSave={async (draft) => {
                const savedDraft = await saveCustomerDraft(draft)
                if (editingSiteId) {
                    setCustomerDrawerMode(null)
                    setEditingSiteId('')
                    setSiteSuccess('Site updated successfully.')
                }
                return savedDraft
            }}
        />}
    </main>
}
