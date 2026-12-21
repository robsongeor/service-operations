using System;
using System.Collections.Generic;
using System.Linq;
using System.Globalization;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace ServiceOperations.Access
{
    // Server-writer extensions are opt-in; legacy four-profile configurations stay valid.
    // Register only after exact identity/role configuration and target-environment tests.
    public sealed class RestrictedAccessPlugin : IPlugin
    {
        readonly Dictionary<string, HashSet<Guid>> roles = new Dictionary<string, HashSet<Guid>>();
        readonly Dictionary<string, Guid> meter = new Dictionary<string, Guid>();
        readonly Dictionary<string, Guid> timecloud = new Dictionary<string, Guid>();
        readonly Dictionary<string, Guid> greentree = new Dictionary<string, Guid>();
        readonly Dictionary<string, Guid> completion = new Dictionary<string, Guid>();
        public RestrictedAccessPlugin(string unsecure, string secure)
        {
            if (String.IsNullOrWhiteSpace(secure)) throw new InvalidPluginExecutionException("Missing access role configuration.");
            foreach (string part in secure.Split(';'))
            {
                string[] pair = part.Split('=');
                if (pair.Length == 2 && new[] { "meterrole", "meteruser", "meterapplication", "timecloudrole", "timeclouduser", "timecloudapplication", "greentreerole", "greentreeuser", "greentreeapplication", "completionrole", "completionuser", "completionapplication" }.Contains(pair[0]))
                {
                    var writer = pair[0].StartsWith("meter", StringComparison.Ordinal) ? meter :
                        pair[0].StartsWith("timecloud", StringComparison.Ordinal) ? timecloud :
                        pair[0].StartsWith("greentree", StringComparison.Ordinal) ? greentree : completion;
                    Guid value;
                    if (writer.ContainsKey(pair[0]) || !Guid.TryParse(pair[1], out value) || value == Guid.Empty)
                        throw new InvalidPluginExecutionException("Invalid server writer configuration.");
                    writer.Add(pair[0], value);
                    continue;
                }
                if (pair.Length != 2 || !new[] { "full", "coordinator", "office", "book" }.Contains(pair[0]) || roles.ContainsKey(pair[0]))
                    throw new InvalidPluginExecutionException("Invalid access role configuration.");
                roles.Add(pair[0], new HashSet<Guid>(pair[1].Split(',').Select(value => Guid.Parse(value.Trim()))));
            }
            if (roles.Count != 4 || roles.Values.Any(set => set.Contains(Guid.Empty)) || roles.Values.Sum(set => set.Count) != roles.Values.SelectMany(set => set).Distinct().Count())
                throw new InvalidPluginExecutionException("Access roles must be distinct and complete.");
            if (meter.Count != 0 && (meter.Count != 3 || roles.Values.Any(set => set.Contains(meter["meterrole"]))))
                throw new InvalidPluginExecutionException("Meter writer requires a separate role, user and application.");
            if (timecloud.Count != 0 && (timecloud.Count != 3 || roles.Values.Any(set => set.Contains(timecloud["timecloudrole"]))))
                throw new InvalidPluginExecutionException("TimeCloud writer requires a separate role, user and application.");
            if (greentree.Count != 0 && (greentree.Count != 3 || roles.Values.Any(set => set.Contains(greentree["greentreerole"]))))
                throw new InvalidPluginExecutionException("GreenTree writer requires a separate role, user and application.");
            if (completion.Count != 0 && (completion.Count != 3 || roles.Values.Any(set => set.Contains(completion["completionrole"]))))
                throw new InvalidPluginExecutionException("Completion writer requires a separate role, user and application.");
            if (WriterOverlap(meter, "meter", timecloud, "timecloud") ||
                WriterOverlap(meter, "meter", greentree, "greentree") ||
                WriterOverlap(timecloud, "timecloud", greentree, "greentree") ||
                WriterOverlap(completion, "completion", meter, "meter") ||
                WriterOverlap(completion, "completion", timecloud, "timecloud") ||
                WriterOverlap(completion, "completion", greentree, "greentree"))
                throw new InvalidPluginExecutionException("Server writer identities must be distinct.");
        }

        static bool WriterOverlap(Dictionary<string, Guid> first, string firstPrefix, Dictionary<string, Guid> second, string secondPrefix)
        {
            return first.Count == 3 && second.Count == 3 &&
                (first[firstPrefix + "role"] == second[secondPrefix + "role"] ||
                 first[firstPrefix + "user"] == second[secondPrefix + "user"] ||
                 first[firstPrefix + "application"] == second[secondPrefix + "application"]);
        }

        public void Execute(IServiceProvider provider)
        {
            var context = (IPluginExecutionContext)provider.GetService(typeof(IPluginExecutionContext));
            var tracing = (ITracingService)provider.GetService(typeof(ITracingService));
            if (context == null || context.Stage != 20 || context.Mode != 0 || !context.IsInTransaction || context.UserId != context.InitiatingUserId)
                throw new InvalidPluginExecutionException("Access guard requires synchronous caller-context PreOperation.");
            var factory = (IOrganizationServiceFactory)provider.GetService(typeof(IOrganizationServiceFactory));
            var service = factory.CreateOrganizationService(context.InitiatingUserId);
            var direct = new QueryExpression("systemuserroles") { ColumnSet = new ColumnSet("roleid") };
            direct.Criteria.AddCondition("systemuserid", ConditionOperator.Equal, context.InitiatingUserId);
            var held = new HashSet<Guid>(service.RetrieveMultiple(direct).Entities.Select(row => row.GetAttributeValue<Guid>("roleid")));
            var teams = new QueryExpression("teamroles") { ColumnSet = new ColumnSet("roleid") };
            teams.AddLink("teammembership", "teamid", "teamid").LinkCriteria.AddCondition("systemuserid", ConditionOperator.Equal, context.InitiatingUserId);
            foreach (var row in service.RetrieveMultiple(teams).Entities) held.Add(row.GetAttributeValue<Guid>("roleid"));
            // Check server identities before privileged human profiles. An application identity
            // never gains a human-profile bypass even if it is assigned another configured role.
            if (completion.Count == 3 && (context.InitiatingUserId == completion["completionuser"] || held.Contains(completion["completionrole"])))
            {
                bool holdsRole;
                var caller = RetrieveServerWriterIdentity(factory, context.InitiatingUserId, completion["completionrole"], out holdsRole);
                CompletionWritePolicy.ValidateCaller(context.InitiatingUserId, caller, holdsRole ? new[] { completion["completionrole"] } : new Guid[0], completion["completionuser"], completion["completionapplication"], completion["completionrole"]);
                var change = context.InputParameters.Contains("Target") ? context.InputParameters["Target"] as Entity : null;
                CompletionWritePolicy.ValidateTarget(context.MessageName, change);
                var current = service.Retrieve(change.LogicalName, change.Id, CompletionWritePolicy.CurrentColumns(change.LogicalName));
                var today = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("New Zealand Standard Time")).Date;
                CompletionWritePolicy.Validate(change, current, today, DateTime.UtcNow);
                return;
            }
            if (greentree.Count == 3 && (context.InitiatingUserId == greentree["greentreeuser"] || held.Contains(greentree["greentreerole"])))
            {
                bool holdsRole;
                var caller = RetrieveServerWriterIdentity(factory, context.InitiatingUserId, greentree["greentreerole"], out holdsRole);
                GreenTreeStatusWritePolicy.ValidateCaller(context.InitiatingUserId, caller, holdsRole ? new[] { greentree["greentreerole"] } : new Guid[0], greentree["greentreeuser"], greentree["greentreeapplication"], greentree["greentreerole"]);
                var change = context.InputParameters.Contains("Target") ? context.InputParameters["Target"] as Entity : null;
                GreenTreeStatusWritePolicy.ValidateTarget(context.MessageName, change);
                var current = service.Retrieve(change.LogicalName, change.Id, GreenTreeStatusWritePolicy.CurrentColumns(change.LogicalName));
                GreenTreeStatusWritePolicy.Validate(change, current);
                return;
            }
            if (timecloud.Count == 3 && (context.InitiatingUserId == timecloud["timeclouduser"] || held.Contains(timecloud["timecloudrole"])))
            {
                bool holdsRole;
                var caller = RetrieveServerWriterIdentity(factory, context.InitiatingUserId, timecloud["timecloudrole"], out holdsRole);
                TimeCloudWritePolicy.ValidateCaller(context.InitiatingUserId, caller, holdsRole ? new[] { timecloud["timecloudrole"] } : new Guid[0], timecloud["timeclouduser"], timecloud["timecloudapplication"], timecloud["timecloudrole"]);
                var change = context.InputParameters.Contains("Target") ? context.InputParameters["Target"] as Entity : null;
                TimeCloudWritePolicy.ValidateTarget(context.MessageName, change);
                var current = service.Retrieve("gr_job", change.Id, new ColumnSet("statecode", "gr_registrationvoid", "gr_timecloudentered", "gr_timecloudjobitemid", "gr_timecloudcode"));
                TimeCloudWritePolicy.Validate(change, current);
                return;
            }
            // Check BEFORE privileged human profiles. A meter identity never gains the full/coordinator
            // bypass, even if somebody accidentally also assigns a broader configured role.
            if (meter.Count == 3 && (context.InitiatingUserId == meter["meteruser"] || held.Contains(meter["meterrole"])))
            {
                bool holdsRole;
                var caller = RetrieveServerWriterIdentity(factory, context.InitiatingUserId, meter["meterrole"], out holdsRole);
                MeterWritePolicy.ValidateCaller(context.InitiatingUserId, caller, holdsRole ? new[] { meter["meterrole"] } : new Guid[0], meter["meteruser"], meter["meterapplication"], meter["meterrole"]);
                var change = context.InputParameters.Contains("Target") ? context.InputParameters["Target"] as Entity : null;
                MeterWritePolicy.ValidateTarget(context.MessageName, change);
                var current = service.Retrieve("gr_job", change.Id, new ColumnSet("gr_status", "statecode", "gr_registrationvoid", "gr_equipment", "gr_hourmeter", "gr_hourmeterrecordeddate", "gr_hourmeterreadingtype", "gr_hourmeterapprovalreference"));
                var today = TimeZoneInfo.ConvertTimeFromUtc(DateTime.UtcNow, TimeZoneInfo.FindSystemTimeZoneById("New Zealand Standard Time")).Date;
                MeterWritePolicy.Validate(change, current, today);
                return;
            }
            string profile = new[] { "full", "coordinator", "office", "book" }.FirstOrDefault(key => roles[key].Overlaps(held));
            if (profile == null) throw new InvalidPluginExecutionException("No permitted application data role.");
            if (profile == "full" || profile == "coordinator") return;
            var target = context.InputParameters.Contains("Target") ? context.InputParameters["Target"] as Entity : null;
            var before = context.PreEntityImages.Contains("Before") ? context.PreEntityImages["Before"] : null;
            if (target == null) throw new InvalidPluginExecutionException("This record operation is not permitted.");
            if (context.MessageName == "Update" && (before == null || before.Id != target.Id || before.LogicalName != target.LogicalName))
                throw new InvalidPluginExecutionException("Required access guard image is unavailable.");
            if (profile == "office" || profile == "book")
            {
                if (IsRegistrationChild(context, target) || IsRegisteredVoidChild(context, target) || IsInitialDispatchChild(context, target)) return;
                TraceRegistrationDenial(tracing, context, target);
            }
            if (target.LogicalName == "gr_job" && context.MessageName == "Update" &&
                (target.Contains("gr_mechanic") || target.Contains("gr_externalsupplierdetails")))
            {
                var current = service.Retrieve("gr_job", target.Id, new ColumnSet("gr_mechanic", "gr_externalsupplierdetails"));
                Entity mechanic = null;
                var reference = target.Contains("gr_mechanic") ? target.GetAttributeValue<EntityReference>("gr_mechanic") : null;
                if (reference != null && reference.LogicalName == "gr_mechanic" && reference.Id != Guid.Empty)
                    mechanic = service.Retrieve("gr_mechanic", reference.Id, new ColumnSet("statecode", "gr_jobassignmentenabled"));
                RestrictedWritePolicy.ValidateJobAssignment(target, current, mechanic);
            }
            RestrictedWritePolicy.Validate(profile, context.MessageName, target, before, context.InitiatingUserId);
        }

        static Entity RetrieveServerWriterIdentity(IOrganizationServiceFactory factory, Guid userId, Guid roleId, out bool holdsRole)
        {
            // Server writers are exact, opt-in identities. Use the system context only for this
            // two-column identity lookup and exact direct membership check so the application role
            // does not need User/Role-directory read.
            // All human-role queries and every business-record read/write remain caller-context operations.
            var identityService = factory.CreateOrganizationService(null);
            if (identityService == null) throw new InvalidPluginExecutionException("Server writer identity verification is unavailable.");
            var membership = new QueryExpression("systemuserroles") { ColumnSet = new ColumnSet(false) };
            membership.Criteria.AddCondition("systemuserid", ConditionOperator.Equal, userId);
            membership.Criteria.AddCondition("roleid", ConditionOperator.Equal, roleId);
            holdsRole = identityService.RetrieveMultiple(membership).Entities.Count == 1;
            return identityService.Retrieve("systemuser", userId, new ColumnSet("applicationid", "isdisabled"));
        }

        static void TraceRegistrationDenial(ITracingService tracing, IPluginExecutionContext context, Entity target)
        {
            if (tracing == null || context == null || target == null) return;
            var parent = context.ParentContext;
            for (int depth = 0; parent != null && depth < 8; depth++, parent = parent.ParentContext)
            {
                if (parent.MessageName != "gr_RegisterJobBookJob" && parent.MessageName != "gr_AllocateJobBookNumber") continue;
                string fields = String.Join(",", target.Attributes.Keys.OrderBy(value => value));
                string inputs = String.Join(",", parent.InputParameters.Keys.OrderBy(value => value));
                tracing.Trace("Registration access shape rejected: operation={0}/{1}; targetFields={2}; parentStage={3}; parentMode={4}; parentTransaction={5}; sameInitiator={6}; parentInputs={7}",
                    context.MessageName, target.LogicalName, fields, parent.Stage, parent.Mode, parent.IsInTransaction,
                    parent.InitiatingUserId == context.InitiatingUserId, inputs);
                return;
            }
            tracing.Trace("Registration access shape rejected without a registration parent: operation={0}/{1}; targetFields={2}",
                context.MessageName, target.LogicalName, String.Join(",", target.Attributes.Keys.OrderBy(value => value)));
        }

        internal static bool IsRegistrationChild(IPluginExecutionContext context, Entity target)
        {
            var parent = context.ParentContext;
            for (int depth = 0; parent != null && depth < 8; depth++, parent = parent.ParentContext)
            {
                if (parent.Stage != 30 || parent.Mode != 0 || !parent.IsInTransaction || parent.InitiatingUserId != context.InitiatingUserId ||
                    (parent.MessageName != "gr_RegisterJobBookJob" && parent.MessageName != "gr_AllocateJobBookNumber")) continue;
                bool creating = parent.MessageName == "gr_RegisterJobBookJob";
                Guid requestId;
                if (!TryId(parent.InputParameters, "RequestId", out requestId)) return false;
                Guid jobId = requestId;
                if (!creating && !TryId(parent.InputParameters, "JobId", out jobId)) return false;
                string book = parent.InputParameters.Contains("Book") ? parent.InputParameters["Book"] as string : null;
                string table = book == "auckland" ? "gr_jobbookentry" :
                    book == "waikato" || book == "hastings" || book == "christchurch" ? "gr_" + book + "jobbookentry" : null;
                if (table == null) return false;

                if (target.LogicalName == "gr_job" && context.MessageName == "Create" && creating)
                {
                    var expected = new HashSet<string>(new[] { "gr_description", "gr_ordernumber", "gr_site", "gr_status", "gr_coordinatormanaged", "gr_operatingbranch" });
                    if (SuppliedChoice(parent.InputParameters, "JobType")) expected.Add("gr_jobtype");
                    if (SuppliedChoice(parent.InputParameters, "ServiceType")) expected.Add("gr_servicetype");
                    foreach (var pair in new[] { new[] { "EquipmentId", "gr_equipment", "gr_equipment" }, new[] { "ContactId", "gr_contact", "gr_contact" }, new[] { "MechanicId", "gr_mechanic", "gr_mechanic" } })
                        if (parent.InputParameters.Contains(pair[0]) && parent.InputParameters[pair[0]] is Guid && (Guid)parent.InputParameters[pair[0]] != Guid.Empty) expected.Add(pair[1]);
                    string externalSupplier = parent.InputParameters.Contains("ExternalSupplierDetails") ? parent.InputParameters["ExternalSupplierDetails"] as string : null;
                    if (!String.IsNullOrWhiteSpace(externalSupplier)) expected.Add("gr_externalsupplierdetails");
                    Guid siteId;
                    bool unknown = parent.InputParameters.Contains("EquipmentUnknown") && parent.InputParameters["EquipmentUnknown"] is bool && (bool)parent.InputParameters["EquipmentUnknown"];
                    var status = target.GetAttributeValue<OptionSetValue>("gr_status");
                    var branch = target.GetAttributeValue<OptionSetValue>("gr_operatingbranch");
                    return target.Id == requestId && RegistrationFields(target, expected.Concat(JobCreateDefaults)) && expected.All(target.Contains) && ValidJobCreateDefaults(target) &&
                        TryId(parent.InputParameters, "SiteId", out siteId) && Reference(target, "gr_site", "gr_site", siteId) &&
                        SameOptionalReference(parent.InputParameters, target, "EquipmentId", "gr_equipment", "gr_equipment") &&
                        SameOptionalReference(parent.InputParameters, target, "ContactId", "gr_contact", "gr_contact") &&
                        SameOptionalReference(parent.InputParameters, target, "MechanicId", "gr_mechanic", "gr_mechanic") &&
                        unknown != target.Contains("gr_equipment") && status != null && status.Value == 122830001 &&
                        branch != null && branch.Value == BranchValue(book) &&
                        !target.GetAttributeValue<bool>("gr_coordinatormanaged") &&
                        SameText(parent.InputParameters, "Description", target.GetAttributeValue<string>("gr_description")) &&
                        SameOptionalChoice(parent.InputParameters, "JobType", target, "gr_jobtype") &&
                        SameOptionalChoice(parent.InputParameters, "ServiceType", target, "gr_servicetype") &&
                        SameText(parent.InputParameters, "OrderNumber", target.GetAttributeValue<string>("gr_ordernumber")) &&
                        SameText(parent.InputParameters, "ExternalSupplierDetails", target.GetAttributeValue<string>("gr_externalsupplierdetails"));
                }
                if (target.LogicalName == "gr_job" && context.MessageName == "Update")
                {
                    string number = target.GetAttributeValue<string>("gr_jobnumber");
                    var branch = target.GetAttributeValue<OptionSetValue>("gr_operatingbranch");
                    return target.Id == jobId && RegistrationFields(target, new[] { "gr_jobnumber", "gr_operatingbranch" }) &&
                        target.Contains("gr_jobnumber") && target.Contains("gr_operatingbranch") && ValidNumber(book, number) &&
                        branch != null && branch.Value == BranchValue(book);
                }
                if (target.LogicalName == table && context.MessageName == "Create")
                {
                    var required = new HashSet<string>(new[] { "gr_stage", "gr_registeredjob", "gr_registrationfingerprint", "gr_description", "gr_customerpo", "gr_site", "gr_customer", "gr_customersnapshot", "gr_sitesnapshot", "gr_addresssnapshot", "gr_entered", "gr_timecloudentered", "gr_addressverified", "gr_addressnotfoundconfirmed", "gr_equipmentreviewrequired" });
                    var allowed = new HashSet<string>(required.Concat(new[] { "gr_jobnumber", "gr_equipment", "gr_fleetsnapshot", "gr_serialsnapshot", "gr_makesnapshot", "gr_modelsnapshot", "gr_contact", "gr_mechanic", "gr_mechanictext" }));
                    var stage = target.GetAttributeValue<OptionSetValue>("gr_stage");
                    string fingerprint = target.GetAttributeValue<string>("gr_registrationfingerprint");
                    bool equipmentReview = target.GetAttributeValue<bool>("gr_equipmentreviewrequired");
                    bool equipmentComplete = new[] { "gr_equipment", "gr_fleetsnapshot", "gr_serialsnapshot", "gr_makesnapshot", "gr_modelsnapshot" }.All(target.Contains);
                    bool equipmentAbsent = new[] { "gr_equipment", "gr_fleetsnapshot", "gr_serialsnapshot", "gr_makesnapshot", "gr_modelsnapshot" }.All(key => !target.Contains(key));
                    bool externalSupplier = parent.InputParameters.Contains("ExternalSupplierDetails") && !String.IsNullOrWhiteSpace(parent.InputParameters["ExternalSupplierDetails"] as string);
                    bool mechanicComplete = externalSupplier
                        ? !target.Contains("gr_mechanic") && target.Contains("gr_mechanictext")
                        : target.Contains("gr_mechanic") == target.Contains("gr_mechanictext");
                    string number = target.GetAttributeValue<string>("gr_jobnumber");
                    return target.Id == requestId && RegistrationFields(target, allowed) && required.All(target.Contains) &&
                        stage != null && stage.Value == 122830004 && Reference(target, "gr_registeredjob", "gr_job", jobId) &&
                        !String.IsNullOrWhiteSpace(fingerprint) && fingerprint.Length == 64 && fingerprint.All(character => Uri.IsHexDigit(character)) &&
                        (equipmentReview ? equipmentAbsent : equipmentComplete) && mechanicComplete &&
                        (!target.Contains("gr_jobnumber") || ValidNumber(book, number));
                }
                return false;
            }
            return false;
        }

        static readonly string[] PlatformManagedFields = {
            "createdby", "createdon", "createdonbehalfby", "importsequencenumber", "modifiedby", "modifiedon", "modifiedonbehalfby",
            "organizationid", "overriddencreatedon", "ownerid", "owningbusinessunit", "owningteam", "owninguser", "statecode", "statuscode",
            "timezoneruleversionnumber", "utcconversiontimezonecode", "versionnumber"
        };
        static readonly string[] JobCreateDefaults = {
            "gr_currentofficeaction", "gr_gtentered", "gr_jobcardstatus", "gr_officeattentionrequired", "gr_registrationvoid", "gr_servicetype",
            "gr_techniciansubmissionfurtherworkrequired", "gr_techniciansubmissionsafetyissueidentified", "gr_techniciansubmissiontokenused", "gr_timecloudentered"
        };
        static bool RegistrationFields(Entity target, IEnumerable<string> businessFields)
        {
            var allowed = new HashSet<string>(businessFields.Concat(PlatformManagedFields).Concat(new[] { target.LogicalName + "id" }), StringComparer.OrdinalIgnoreCase);
            return target.Attributes.Keys.All(allowed.Contains);
        }
        static bool ValidJobCreateDefaults(Entity target)
        {
            foreach (string field in new[] { "gr_gtentered", "gr_officeattentionrequired", "gr_registrationvoid", "gr_techniciansubmissionfurtherworkrequired", "gr_techniciansubmissionsafetyissueidentified", "gr_techniciansubmissiontokenused", "gr_timecloudentered" })
                if (target.Contains(field) && (!(target[field] is bool) || (bool)target[field])) return false;
            foreach (string field in new[] { "gr_currentofficeaction", "gr_jobcardstatus", "gr_servicetype" })
                if (target.Contains(field) && target[field] != null && !(target[field] is OptionSetValue)) return false;
            return true;
        }

        static bool TryId(ParameterCollection values, string key, out Guid id)
        {
            id = Guid.Empty;
            if (!values.Contains(key) || !(values[key] is Guid)) return false;
            id = (Guid)values[key];
            return id != Guid.Empty;
        }
        static bool Reference(Entity target, string field, string table, Guid id)
        {
            var reference = target.GetAttributeValue<EntityReference>(field);
            return reference != null && reference.LogicalName == table && reference.Id == id;
        }
        static bool SameOptionalReference(ParameterCollection inputs, Entity target, string input, string field, string table)
        {
            bool supplied = inputs.Contains(input) && inputs[input] is Guid && (Guid)inputs[input] != Guid.Empty;
            return supplied ? Reference(target, field, table, (Guid)inputs[input]) : !target.Contains(field);
        }
        static bool SameText(ParameterCollection inputs, string input, string value)
        {
            string supplied = inputs.Contains(input) ? inputs[input] as string : null;
            return String.Equals((supplied ?? "").Trim(), value ?? "", StringComparison.Ordinal);
        }
        static bool SameChoice(ParameterCollection inputs, string input, Entity target, string field)
        {
            var value = target.GetAttributeValue<OptionSetValue>(field);
            return inputs.Contains(input) && inputs[input] is int && value != null && value.Value == (int)inputs[input];
        }
        static bool SameOptionalChoice(ParameterCollection inputs, string input, Entity target, string field)
        {
            bool supplied = SuppliedChoice(inputs, input);
            return supplied ? SameChoice(inputs, input, target, field) : !target.Contains(field) ||
                (target.GetAttributeValue<OptionSetValue>(field) != null && target.GetAttributeValue<OptionSetValue>(field).Value == 122830003);
        }
        static bool SuppliedChoice(ParameterCollection inputs, string input)
        {
            // Optional Integer Custom API parameters can arrive as zero when omitted by
            // legacy Web API clients. Zero is not a valid classification Choice value.
            return inputs.Contains(input) && inputs[input] is int && (int)inputs[input] != 0;
        }
        static bool ValidNumber(string book, string number)
        {
            if (String.IsNullOrWhiteSpace(number) || number.Length > 30) return false;
            string prefix = book == "waikato" ? "WJ" : book == "hastings" ? "HJ" : book == "christchurch" ? "CJ" : "";
            return System.Text.RegularExpressions.Regex.IsMatch(number, "^" + prefix + "[0-9]+$");
        }
        static int BranchValue(string book)
        {
            return book == "auckland" ? 122830000 : book == "waikato" ? 122830001 :
                book == "hastings" ? 122830002 : book == "christchurch" ? 122830003 : -1;
        }

        internal static bool IsRegisteredVoidChild(IPluginExecutionContext context, Entity target)
        {
            if (context.MessageName != "Update") return false;
            var parent = context.ParentContext;
            for (int depth = 0; parent != null && depth < 8; depth++, parent = parent.ParentContext)
            {
                if (parent.Stage != 30 || parent.Mode != 0 || !parent.IsInTransaction || parent.InitiatingUserId != context.InitiatingUserId ||
                    parent.MessageName != "gr_VoidRegisteredJobBookEntry") continue;
                string reason = parent.InputParameters.Contains("Reason") ? parent.InputParameters["Reason"] as string : null;
                reason = reason == null ? null : reason.Trim();
                if (target.LogicalName == "gr_job")
                {
                    return parent.InputParameters.Contains("JobId") && parent.InputParameters["JobId"] is Guid &&
                        (Guid)parent.InputParameters["JobId"] == target.Id && target.Attributes.Keys.Count == 2 &&
                        target.GetAttributeValue<bool>("gr_registrationvoid") &&
                        String.Equals(target.GetAttributeValue<string>("gr_registrationvoidreason"), reason, StringComparison.Ordinal);
                }
                if (!new[] { "gr_jobbookentry", "gr_waikatojobbookentry", "gr_hastingsjobbookentry", "gr_christchurchjobbookentry" }.Contains(target.LogicalName)) return false;
                string book = parent.InputParameters.Contains("Book") ? parent.InputParameters["Book"] as string : null;
                string table = book == "auckland" ? "gr_jobbookentry" :
                    book == "waikato" || book == "hastings" || book == "christchurch" ? "gr_" + book + "jobbookentry" : null;
                var stage = target.GetAttributeValue<OptionSetValue>("gr_stage");
                return table == target.LogicalName && parent.InputParameters.Contains("LedgerId") && parent.InputParameters["LedgerId"] is Guid &&
                    (Guid)parent.InputParameters["LedgerId"] == target.Id && target.Attributes.Keys.Count == 2 &&
                    stage != null && stage.Value == 122830003 && String.Equals(target.GetAttributeValue<string>("gr_voidreason"), reason, StringComparison.Ordinal);
            }
            return false;
        }

        internal static bool IsInitialDispatchChild(IPluginExecutionContext context, Entity target)
        {
            var parent = context.ParentContext;
            for (int depth = 0; parent != null && depth < 8; depth++, parent = parent.ParentContext)
            {
                if (parent.Stage != 30 || parent.Mode != 0 || !parent.IsInTransaction || parent.InitiatingUserId != context.InitiatingUserId ||
                    parent.MessageName != "gr_QueueInitialJobDispatch") continue;
                if (context.MessageName == "Update" && target.LogicalName == "gr_job")
                {
                    var status = target.GetAttributeValue<OptionSetValue>("gr_status");
                    return parent.InputParameters.Contains("JobId") && parent.InputParameters["JobId"] is Guid &&
                        (Guid)parent.InputParameters["JobId"] == target.Id && RegistrationFields(target, new[] { "gr_status" }) &&
                        target.Contains("gr_status") && status != null && status.Value == 122830000;
                }
                if (context.MessageName != "Create" || target.LogicalName != "gr_emaildispatch") return false;
                var expected = new HashSet<string>(new[] { "gr_name", "gr_recipientemail", "gr_recipientname", "gr_subject", "gr_body", "gr_emailsent", "gr_requestedon", "gr_job", "gr_jobdispatchfingerprint" });
                var job = target.GetAttributeValue<EntityReference>("gr_job");
                string fingerprint = target.GetAttributeValue<string>("gr_jobdispatchfingerprint");
                return RegistrationFields(target, expected) && expected.All(target.Contains) &&
                    parent.InputParameters.Contains("RequestId") && parent.InputParameters["RequestId"] is Guid && (Guid)parent.InputParameters["RequestId"] == target.Id &&
                    parent.InputParameters.Contains("JobId") && parent.InputParameters["JobId"] is Guid && job != null && job.LogicalName == "gr_job" && job.Id == (Guid)parent.InputParameters["JobId"] &&
                    parent.InputParameters.Contains("RecipientEmail") && String.Equals((parent.InputParameters["RecipientEmail"] as string ?? "").Trim(), target.GetAttributeValue<string>("gr_recipientemail"), StringComparison.OrdinalIgnoreCase) &&
                    parent.InputParameters.Contains("Subject") && String.Equals((parent.InputParameters["Subject"] as string ?? "").Trim(), target.GetAttributeValue<string>("gr_subject"), StringComparison.Ordinal) &&
                    parent.InputParameters.Contains("Body") && String.Equals((parent.InputParameters["Body"] as string ?? "").Trim(), target.GetAttributeValue<string>("gr_body"), StringComparison.Ordinal) &&
                    !target.GetAttributeValue<bool>("gr_emailsent") && target["gr_requestedon"] is DateTime &&
                    !String.IsNullOrWhiteSpace(target.GetAttributeValue<string>("gr_name")) && !String.IsNullOrWhiteSpace(target.GetAttributeValue<string>("gr_recipientname")) &&
                    !String.IsNullOrWhiteSpace(fingerprint) && fingerprint.Length == 64 && fingerprint.All(character => Uri.IsHexDigit(character));
            }
            return false;
        }
    }

    public static class GreenTreeStatusWritePolicy
    {
        static readonly string[] Ledgers = { "gr_jobbookentry", "gr_waikatojobbookentry", "gr_hastingsjobbookentry", "gr_christchurchjobbookentry" };
        static readonly string[] Fields = { "gr_gtentered", "gr_entered", "gr_greentreestatus", "gr_greentreestatuscheckedon" };
        static readonly string[] PlatformFields = { "gr_jobid", "gr_jobbookentryid", "gr_waikatojobbookentryid", "gr_hastingsjobbookentryid", "gr_christchurchjobbookentryid", "modifiedby", "modifiedon", "modifiedonbehalfby", "timezoneruleversionnumber", "utcconversiontimezonecode" };
        static readonly string[] Statuses = { "open", "closed", "finalised" };
        static void Require(bool value, string reason) { if (!value) throw new InvalidPluginExecutionException("The requested change is outside the approved GreenTree status operation (" + reason + ")."); }
        public static void ValidateCaller(Guid callerId, Entity caller, IEnumerable<Guid> held, Guid userId, Guid applicationId, Guid roleId)
        {
            Require(userId != Guid.Empty && applicationId != Guid.Empty && roleId != Guid.Empty && callerId == userId &&
                caller != null && caller.Id == userId && caller.LogicalName == "systemuser" &&
                caller.GetAttributeValue<Guid>("applicationid") == applicationId && caller.Contains("isdisabled") &&
                !caller.GetAttributeValue<bool>("isdisabled") && held.Contains(roleId), "CALLER");
        }
        static int Rank(string value)
        {
            if (value == "open") return 1;
            if (value == "closed") return 2;
            if (value == "finalised") return 3;
            return 0;
        }
        static string Marker(Entity target) { return target != null && target.LogicalName == "gr_job" ? "gr_gtentered" : "gr_entered"; }
        public static ColumnSet CurrentColumns(string table)
        {
            Require(table == "gr_job" || Ledgers.Contains(table), "TARGET");
            return table == "gr_job"
                ? new ColumnSet("statecode", "gr_registrationvoid", "gr_gtentered", "gr_greentreestatus", "gr_greentreestatuscheckedon")
                : new ColumnSet("statecode", "gr_entered", "gr_greentreestatus", "gr_greentreestatuscheckedon");
        }
        public static bool IsTarget(Entity target)
        {
            return target != null && target.Attributes.Keys.Any(key => Fields.Contains(key, StringComparer.OrdinalIgnoreCase));
        }
        public static void ValidateTarget(string message, Entity target)
        {
            Require(message == "Update" && target != null && target.Id != Guid.Empty &&
                (target.LogicalName == "gr_job" || Ledgers.Contains(target.LogicalName)), "TARGET");
            var marker = Marker(target);
            var allowed = new HashSet<string>(new[] { marker, "gr_greentreestatus", "gr_greentreestatuscheckedon" }.Concat(PlatformFields), StringComparer.OrdinalIgnoreCase);
            var unexpected = target.Attributes.Keys.Where(key => !allowed.Contains(key)).OrderBy(key => key).ToArray();
            Require(unexpected.Length == 0 && target.Contains("gr_greentreestatuscheckedon"),
                "TARGET_FIELDS unexpected=" + String.Join(",", unexpected) + " missingCheckedOn=" + (!target.Contains("gr_greentreestatuscheckedon")));
            Require(target["gr_greentreestatuscheckedon"] is DateTime &&
                ((DateTime)target["gr_greentreestatuscheckedon"]).ToUniversalTime() <= DateTime.UtcNow.AddMinutes(5), "CHECKED_ON");
            bool hasMarker = target.Contains(marker);
            bool hasStatus = target.Contains("gr_greentreestatus");
            Require(hasMarker == hasStatus, "STATUS_PAIR");
            if (hasStatus)
                Require(target[marker] is bool && (bool)target[marker] &&
                    Statuses.Contains(target["gr_greentreestatus"] as string, StringComparer.Ordinal), "STATUS_VALUE");
        }
        public static void Validate(Entity target, Entity current)
        {
            ValidateTarget("Update", target);
            Require(current != null && current.Id == target.Id && current.LogicalName == target.LogicalName, "CURRENT");
            var state = current.GetAttributeValue<OptionSetValue>("statecode");
            Require(state != null && state.Value == 0, "ACTIVE");
            if (target.LogicalName == "gr_job") Require(!current.GetAttributeValue<bool>("gr_registrationvoid"), "VOID");
            var previousChecked = current.GetAttributeValue<DateTime?>("gr_greentreestatuscheckedon");
            var nextChecked = (DateTime)target["gr_greentreestatuscheckedon"];
            Require(!previousChecked.HasValue || previousChecked.Value.ToUniversalTime() <= nextChecked.ToUniversalTime(), "CHECKED_ON_ORDER");
            var marker = Marker(target);
            string previousStatus = current.GetAttributeValue<string>("gr_greentreestatus") ?? "";
            if (!target.Contains("gr_greentreestatus"))
            {
                Require(!current.GetAttributeValue<bool>(marker) && String.IsNullOrWhiteSpace(previousStatus), "NOT_ENTERED_STATE");
                return;
            }
            string nextStatus = target.GetAttributeValue<string>("gr_greentreestatus");
            Require(!current.GetAttributeValue<bool>(marker) || (bool)target[marker], "MARKER_ORDER");
            Require(Rank(nextStatus) >= Rank(previousStatus) ||
                (String.Equals(previousStatus, "closed", StringComparison.Ordinal) && String.Equals(nextStatus, "open", StringComparison.Ordinal)), "STATUS_ORDER");
        }
    }

    public static class TimeCloudWritePolicy
    {
        static readonly string[] Fields = { "gr_timecloudentered", "gr_timecloudjobitemid", "gr_timecloudcode" };
        static readonly string[] PlatformFields = { "gr_jobid", "modifiedby", "modifiedon", "modifiedonbehalfby" };
        static void Require(bool value, string reason) { if (!value) throw new InvalidPluginExecutionException("The requested change is outside the approved TimeCloud confirmation operation (" + reason + ")."); }
        public static void ValidateCaller(Guid callerId, Entity caller, IEnumerable<Guid> held, Guid userId, Guid applicationId, Guid roleId)
        {
            Require(userId != Guid.Empty && applicationId != Guid.Empty && roleId != Guid.Empty && callerId == userId &&
                caller != null && caller.Id == userId && caller.LogicalName == "systemuser" &&
                caller.GetAttributeValue<Guid>("applicationid") == applicationId && caller.Contains("isdisabled") &&
                !caller.GetAttributeValue<bool>("isdisabled") && held.Contains(roleId), "CALLER");
        }
        public static void ValidateTarget(string message, Entity target)
        {
            Require(message == "Update" && target != null && target.LogicalName == "gr_job" && target.Id != Guid.Empty, "TARGET");
            var unexpected = target.Attributes.Keys.Where(key => !Fields.Contains(key, StringComparer.OrdinalIgnoreCase) && !PlatformFields.Contains(key, StringComparer.OrdinalIgnoreCase)).OrderBy(key => key).ToArray();
            var missing = Fields.Where(key => !target.Contains(key)).OrderBy(key => key).ToArray();
            Require(unexpected.Length == 0 && missing.Length == 0, "TARGET_FIELDS unexpected=" + String.Join(",", unexpected) + " missing=" + String.Join(",", missing));
            var itemId = target["gr_timecloudjobitemid"] as string;
            var code = target["gr_timecloudcode"] as string;
            Require(target["gr_timecloudentered"] is bool && (bool)target["gr_timecloudentered"] &&
                !String.IsNullOrWhiteSpace(itemId) && itemId.Length <= 100 && itemId == itemId.Trim() &&
                !String.IsNullOrWhiteSpace(code) && code.Length <= 100 && code == code.Trim(), "TARGET_VALUES");
        }
        public static void Validate(Entity target, Entity current)
        {
            ValidateTarget("Update", target);
            Require(current != null && current.Id == target.Id && current.LogicalName == "gr_job" &&
                current.GetAttributeValue<OptionSetValue>("statecode") != null && current.GetAttributeValue<OptionSetValue>("statecode").Value == 0 &&
                !current.GetAttributeValue<bool>("gr_registrationvoid"), "CURRENT_STATE");
            var itemId = (string)target["gr_timecloudjobitemid"];
            var code = (string)target["gr_timecloudcode"];
            if (current.GetAttributeValue<bool>("gr_timecloudentered"))
                Require(String.Equals(current.GetAttributeValue<string>("gr_timecloudjobitemid"), itemId, StringComparison.Ordinal) &&
                    String.Equals(current.GetAttributeValue<string>("gr_timecloudcode"), code, StringComparison.Ordinal), "CONFIRMED_MISMATCH");
            else
                Require(String.IsNullOrWhiteSpace(current.GetAttributeValue<string>("gr_timecloudjobitemid")) &&
                    String.IsNullOrWhiteSpace(current.GetAttributeValue<string>("gr_timecloudcode")), "PARTIAL_CONFIRMATION");
        }
    }

    public static class MeterWritePolicy
    {
        static readonly string[] Fields = { "gr_hourmeter", "gr_hourmeterreadingtype", "gr_hourmeterrecordeddate", "gr_hourmeterapprovalreference" };
        static void Require(bool value) { if (!value) throw new InvalidPluginExecutionException("The requested change is outside the approved Job meter operation."); }
        public static void ValidateCaller(Guid callerId, Entity caller, IEnumerable<Guid> held, Guid userId, Guid applicationId, Guid roleId)
        {
            Require(userId != Guid.Empty && applicationId != Guid.Empty && roleId != Guid.Empty && callerId == userId &&
                caller != null && caller.Id == userId && caller.LogicalName == "systemuser" &&
                caller.GetAttributeValue<Guid>("applicationid") == applicationId && caller.Contains("isdisabled") &&
                !caller.GetAttributeValue<bool>("isdisabled") && held.Contains(roleId));
        }
        public static void ValidateTarget(string message, Entity target)
        {
            Require(message == "Update" && target != null && target.LogicalName == "gr_job" && target.Id != Guid.Empty);
            Require(target.Attributes.Count == Fields.Length && Fields.All(target.Contains));
            Require(target["gr_hourmeter"] is int && (int)target["gr_hourmeter"] >= 0 &&
                target["gr_hourmeterreadingtype"] is OptionSetValue && ((OptionSetValue)target["gr_hourmeterreadingtype"]).Value == 122830000 &&
                target["gr_hourmeterrecordeddate"] is DateTime && target["gr_hourmeterapprovalreference"] is string);
        }
        public static void Validate(Entity target, Entity current, DateTime today)
        {
            ValidateTarget("Update", target);
            Require(current != null && current.Id == target.Id && current.LogicalName == "gr_job");
            Require(current.GetAttributeValue<OptionSetValue>("statecode") != null && current.GetAttributeValue<OptionSetValue>("statecode").Value == 0 &&
                current.GetAttributeValue<OptionSetValue>("gr_status") != null && current.GetAttributeValue<OptionSetValue>("gr_status").Value != 122830003 &&
                !current.GetAttributeValue<bool>("gr_registrationvoid"));
            var equipment = current.GetAttributeValue<EntityReference>("gr_equipment");
            Require(equipment != null && equipment.LogicalName == "gr_equipment" && equipment.Id != Guid.Empty);
            var date = (DateTime)target["gr_hourmeterrecordeddate"];
            Require(date.TimeOfDay == TimeSpan.Zero && date.Date <= today.Date && date.Year >= 1);
            var reference = ((string)target["gr_hourmeterapprovalreference"]).Split('|');
            Guid reviewId;
            Require(reference.Length == 4 && Guid.TryParseExact(reference[0], "D", out reviewId) && reviewId != Guid.Empty);
            Require(reference[1] == ((int)target["gr_hourmeter"]).ToString(CultureInfo.InvariantCulture) &&
                reference[2] == date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) &&
                String.Equals(reference[3], equipment.Id.ToString("D"), StringComparison.OrdinalIgnoreCase));
            var previous = current.GetAttributeValue<DateTime?>("gr_hourmeterrecordeddate");
            Require(!previous.HasValue || previous.Value.Date <= date.Date);
            Require(!previous.HasValue || previous.Value.Date != date.Date || !current.Contains("gr_hourmeter") ||
                current.GetAttributeValue<int?>("gr_hourmeter") == (int)target["gr_hourmeter"]);
            if (String.Equals(current.GetAttributeValue<string>("gr_hourmeterapprovalreference"), (string)target["gr_hourmeterapprovalreference"], StringComparison.Ordinal))
                Require(current.GetAttributeValue<int?>("gr_hourmeter") == (int)target["gr_hourmeter"] && previous.HasValue && previous.Value.Date == date.Date &&
                    current.GetAttributeValue<OptionSetValue>("gr_hourmeterreadingtype") != null && current.GetAttributeValue<OptionSetValue>("gr_hourmeterreadingtype").Value == 122830000);
        }
    }

    public static class CompletionWritePolicy
    {
        static readonly string[] MeterFields = { "gr_hourmeter", "gr_hourmeterreadingtype", "gr_hourmeterrecordeddate", "gr_hourmeterapprovalreference" };
        static readonly string[] JobFields = { "gr_status", "gr_completeddate" };
        static readonly string[] EquipmentFields = { "gr_currenthourmeter", "gr_currenthourmeterrecordeddate" };
        static void Require(bool value, string reason) { if (!value) throw new InvalidPluginExecutionException("The requested change is outside the approved Job completion operation (" + reason + ")."); }
        public static void ValidateCaller(Guid callerId, Entity caller, IEnumerable<Guid> held, Guid userId, Guid applicationId, Guid roleId)
        {
            Require(userId != Guid.Empty && applicationId != Guid.Empty && roleId != Guid.Empty && callerId == userId &&
                caller != null && caller.Id == userId && caller.LogicalName == "systemuser" &&
                caller.GetAttributeValue<Guid>("applicationid") == applicationId && caller.Contains("isdisabled") &&
                !caller.GetAttributeValue<bool>("isdisabled") && held.Contains(roleId), "CALLER");
        }
        public static ColumnSet CurrentColumns(string table)
        {
            Require(table == "gr_job" || table == "gr_equipment", "TARGET");
            return table == "gr_job"
                ? new ColumnSet("statecode", "gr_status", "gr_registrationvoid", "gr_equipment", "gr_hourmeter", "gr_hourmeterrecordeddate", "gr_hourmeterreadingtype", "gr_hourmeterapprovalreference")
                : new ColumnSet("statecode", "gr_currenthourmeter", "gr_currenthourmeterrecordeddate");
        }
        public static void ValidateTarget(string message, Entity target)
        {
            Require(message == "Update" && target != null && target.Id != Guid.Empty &&
                (target.LogicalName == "gr_job" || target.LogicalName == "gr_equipment"), "TARGET");
            if (target.LogicalName == "gr_equipment")
            {
                Require(target.Attributes.Count == EquipmentFields.Length && EquipmentFields.All(target.Contains) &&
                    target["gr_currenthourmeter"] is int && (int)target["gr_currenthourmeter"] >= 0 &&
                    target["gr_currenthourmeterrecordeddate"] is DateTime, "EQUIPMENT_FIELDS");
                return;
            }
            bool hasMeter = MeterFields.Any(target.Contains);
            var expected = hasMeter ? JobFields.Concat(MeterFields).ToArray() : JobFields;
            Require(target.Attributes.Count == expected.Length && expected.All(target.Contains) &&
                target["gr_status"] is OptionSetValue && ((OptionSetValue)target["gr_status"]).Value == 122830003 &&
                target["gr_completeddate"] is DateTime, "JOB_FIELDS");
            if (hasMeter) Require(target["gr_hourmeter"] is int && (int)target["gr_hourmeter"] >= 0 &&
                target["gr_hourmeterreadingtype"] is OptionSetValue && ((OptionSetValue)target["gr_hourmeterreadingtype"]).Value == 122830000 &&
                target["gr_hourmeterrecordeddate"] is DateTime && target["gr_hourmeterapprovalreference"] is string, "METER_FIELDS");
        }
        static void ValidateReading(int hours, DateTime date, DateTime? previousDate, int? previousHours, DateTime today)
        {
            Require(hours >= 0 && date.TimeOfDay == TimeSpan.Zero && date.Date <= today.Date && date.Year >= 1, "READING");
            Require(!previousDate.HasValue || previousDate.Value.Date <= date.Date, "OLDER_READING");
            Require(!previousDate.HasValue || previousDate.Value.Date != date.Date || !previousHours.HasValue || previousHours.Value == hours, "CONFLICTING_READING");
        }
        public static void Validate(Entity target, Entity current, DateTime today, DateTime utcNow)
        {
            ValidateTarget("Update", target);
            Require(current != null && current.Id == target.Id && current.LogicalName == target.LogicalName, "CURRENT");
            Require(current.GetAttributeValue<OptionSetValue>("statecode") != null && current.GetAttributeValue<OptionSetValue>("statecode").Value == 0, "CURRENT_STATE");
            if (target.LogicalName == "gr_equipment")
            {
                ValidateReading((int)target["gr_currenthourmeter"], (DateTime)target["gr_currenthourmeterrecordeddate"],
                    current.GetAttributeValue<DateTime?>("gr_currenthourmeterrecordeddate"), current.GetAttributeValue<int?>("gr_currenthourmeter"), today);
                return;
            }
            var status = current.GetAttributeValue<OptionSetValue>("gr_status");
            Require(status != null && (status.Value == 122830000 || status.Value == 122830004) && !current.GetAttributeValue<bool>("gr_registrationvoid"), "JOB_STATE");
            var completed = (DateTime)target["gr_completeddate"];
            Require(completed.Year >= 2000 && completed.ToUniversalTime() <= utcNow.AddMinutes(5), "COMPLETED_DATE");
            if (!target.Contains("gr_hourmeter")) return;
            var equipment = current.GetAttributeValue<EntityReference>("gr_equipment");
            Require(equipment != null && equipment.LogicalName == "gr_equipment" && equipment.Id != Guid.Empty, "EQUIPMENT");
            var hours = (int)target["gr_hourmeter"];
            var date = (DateTime)target["gr_hourmeterrecordeddate"];
            ValidateReading(hours, date, current.GetAttributeValue<DateTime?>("gr_hourmeterrecordeddate"), current.GetAttributeValue<int?>("gr_hourmeter"), today);
            var reference = ((string)target["gr_hourmeterapprovalreference"]).Split('|');
            Guid reviewId;
            Require(reference.Length == 4 && Guid.TryParseExact(reference[0], "D", out reviewId) && reviewId != Guid.Empty &&
                reference[1] == hours.ToString(CultureInfo.InvariantCulture) &&
                reference[2] == date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) &&
                String.Equals(reference[3], equipment.Id.ToString("D"), StringComparison.OrdinalIgnoreCase), "APPROVAL_REFERENCE");
        }
    }

    public static class RestrictedWritePolicy
    {
        static readonly string[] Ledgers = { "gr_jobbookentry", "gr_waikatojobbookentry", "gr_hastingsjobbookentry", "gr_christchurchjobbookentry" };
        static readonly string[] JobDetails = { "gr_description", "gr_ordernumber", "gr_jobtype", "gr_servicetype", "gr_equipment", "gr_site", "gr_contact", "gr_mechanic", "gr_externalsupplierdetails" };
        static readonly string[] EquipmentDetails = {
            "gr_fleet", "gr_alternatefleetnumbers", "gr_make", "gr_model", "gr_serial", "gr_site",
            "gr_registrationnumber", "gr_compliancestatus", "gr_wofrequired", "gr_currentwofexpiry", "gr_regoexpiry",
            "gr_servicingstatus"
        };
        static readonly string[] IntakeDetails = { "gr_description", "gr_customerpo", "gr_equipment", "gr_customer", "gr_site", "gr_contact", "gr_fleetsnapshot", "gr_serialsnapshot", "gr_makesnapshot", "gr_modelsnapshot", "gr_customersnapshot", "gr_sitesnapshot", "gr_addresssnapshot", "gr_addressverified", "gr_addressnotfoundconfirmed", "gr_equipmentreviewrequired" };
        static readonly string[] SiteCreateDefaults = { "gr_inductionrequired" };
        // Dataverse can enrich a Create Target before a synchronous PreOperation plug-in runs.
        // These are platform-owned attributes, not additional business fields granted to the
        // Office or Job Book Admin profile. Writable defaults are validated below.
        static readonly string[] CreatePlatformFields = {
            "createdby", "createdon", "createdonbehalfby", "importsequencenumber", "modifiedby", "modifiedon", "modifiedonbehalfby",
            "organizationid", "ownerid", "owningbusinessunit", "owningteam", "owninguser", "statecode", "statuscode",
            "timezoneruleversionnumber", "utcconversiontimezonecode", "versionnumber"
        };
        static void Deny() { throw new InvalidPluginExecutionException("The requested change is outside this role's permitted actions."); }
        static void Fields(Entity target, IEnumerable<string> allowed)
        {
            var set = new HashSet<string>(allowed, StringComparer.OrdinalIgnoreCase);
            if (target.Attributes.Keys.Any(key => !set.Contains(key))) Deny();
        }
        static void GreenTreeStatus(Entity target, string marker)
        {
            if (target.Contains("gr_greentreestatuscheckedon"))
            {
                if (!(target["gr_greentreestatuscheckedon"] is DateTime) ||
                    ((DateTime)target["gr_greentreestatuscheckedon"]).ToUniversalTime() > DateTime.UtcNow.AddMinutes(5)) Deny();
            }
            if (target.Contains("gr_greentreestatus"))
            {
                var value = target["gr_greentreestatus"] as string;
                if (!target.Contains(marker) || !(target[marker] is bool) || !(bool)target[marker] ||
                    !new[] { "open", "closed", "finalised" }.Contains(value, StringComparer.Ordinal)) Deny();
            }
        }
        static void ValidateJobClassification(Entity target, Entity before)
        {
            if (!target.Contains("gr_jobtype") && !target.Contains("gr_servicetype")) return;
            var jobType = target.Contains("gr_jobtype") ? target.GetAttributeValue<OptionSetValue>("gr_jobtype") : before.GetAttributeValue<OptionSetValue>("gr_jobtype");
            var serviceType = target.Contains("gr_servicetype") ? target.GetAttributeValue<OptionSetValue>("gr_servicetype") : before.GetAttributeValue<OptionSetValue>("gr_servicetype");
            if (jobType == null || !new[] { 122830000, 122830001, 122830002, 122830005, 122830006 }.Contains(jobType.Value)) Deny();
            if (jobType.Value == 122830001)
            {
                if (serviceType == null || !new[] { 122830000, 122830001, 122830002, 122830004 }.Contains(serviceType.Value)) Deny();
            }
            else if (serviceType != null && serviceType.Value != 122830003) Deny();
        }
        static void ValidateEquipmentServicingStatus(Entity target)
        {
            if (!target.Contains("gr_servicingstatus")) return;
            var value = target.GetAttributeValue<OptionSetValue>("gr_servicingstatus");
            if (value == null || !new[] { 122830000, 122830001, 122830002 }.Contains(value.Value)) Deny();
        }
        public static void ValidateJobAssignment(Entity target, Entity current, Entity mechanic)
        {
            if (target == null || current == null || target.LogicalName != "gr_job" || current.LogicalName != "gr_job" || target.Id != current.Id || target.Id == Guid.Empty) Deny();
            if (!target.Contains("gr_mechanic") && !target.Contains("gr_externalsupplierdetails")) return;

            EntityReference nextMechanic = target.Contains("gr_mechanic")
                ? target.GetAttributeValue<EntityReference>("gr_mechanic")
                : current.GetAttributeValue<EntityReference>("gr_mechanic");
            string nextSupplier = target.Contains("gr_externalsupplierdetails")
                ? target.GetAttributeValue<string>("gr_externalsupplierdetails")
                : current.GetAttributeValue<string>("gr_externalsupplierdetails");
            nextSupplier = (nextSupplier ?? "").Trim();
            if (nextSupplier.Length > 1000 || (nextMechanic != null && !String.IsNullOrWhiteSpace(nextSupplier))) Deny();

            if (target.Contains("gr_mechanic") && nextMechanic != null)
            {
                if (nextMechanic.LogicalName != "gr_mechanic" || nextMechanic.Id == Guid.Empty || mechanic == null ||
                    mechanic.LogicalName != "gr_mechanic" || mechanic.Id != nextMechanic.Id) Deny();
                var state = mechanic.GetAttributeValue<OptionSetValue>("statecode");
                if (state == null || state.Value != 0 ||
                    (mechanic.Contains("gr_jobassignmentenabled") && (!(mechanic["gr_jobassignmentenabled"] is bool) || !(bool)mechanic["gr_jobassignmentenabled"]))) Deny();
            }
        }
        static void ValidateCreate(Entity target, IEnumerable<string> businessFields, Guid initiatingUserId)
        {
            Fields(target, businessFields.Concat(CreatePlatformFields).Concat(new[] { target.LogicalName + "id" }));
            string primaryKey = target.LogicalName + "id";
            if (target.Contains(primaryKey) && (!(target[primaryKey] is Guid) || (Guid)target[primaryKey] != target.Id)) Deny();
            if (target.Contains("ownerid"))
            {
                var owner = target.GetAttributeValue<EntityReference>("ownerid");
                if (initiatingUserId == Guid.Empty || owner == null || owner.LogicalName != "systemuser" || owner.Id != initiatingUserId) Deny();
            }
            if (target.Contains("statecode"))
            {
                var state = target.GetAttributeValue<OptionSetValue>("statecode");
                if (state == null || state.Value != 0) Deny();
            }
            if (target.Contains("statuscode"))
            {
                var status = target.GetAttributeValue<OptionSetValue>("statuscode");
                if (status == null || status.Value != 1) Deny();
            }
            foreach (string field in new[] { "createdby", "modifiedby" })
            {
                if (!target.Contains(field)) continue;
                var actor = target.GetAttributeValue<EntityReference>(field);
                if (initiatingUserId == Guid.Empty || actor == null || actor.LogicalName != "systemuser" || actor.Id != initiatingUserId) Deny();
            }
            foreach (string field in new[] { "createdon", "modifiedon" })
            {
                if (!target.Contains(field)) continue;
                if (!(target[field] is DateTime)) Deny();
                var timestamp = ((DateTime)target[field]).ToUniversalTime();
                if (timestamp < DateTime.UtcNow.AddHours(-1) || timestamp > DateTime.UtcNow.AddMinutes(5)) Deny();
            }
        }
        static void ValidateSiteCreate(Entity target, Guid initiatingUserId)
        {
            ValidateCreate(target, new[] { "gr_name", "gr_address", "gr_customer" }.Concat(SiteCreateDefaults), initiatingUserId);
            // The Site table supplies this Two Options default during Create even when the
            // browser submits only name, address and Customer. Restricted users may accept the
            // safe default, but cannot use Site creation to configure induction requirements.
            if (target.Contains("gr_inductionrequired") &&
                (!(target["gr_inductionrequired"] is bool) || (bool)target["gr_inductionrequired"])) Deny();
        }
        static bool SamePlatformValue(object left, object right)
        {
            if (left == null || right == null) return left == null && right == null;
            var leftReference = left as EntityReference;
            var rightReference = right as EntityReference;
            if (leftReference != null || rightReference != null)
                return leftReference != null && rightReference != null && leftReference.Id == rightReference.Id &&
                    String.Equals(leftReference.LogicalName, rightReference.LogicalName, StringComparison.OrdinalIgnoreCase);
            var leftOption = left as OptionSetValue;
            var rightOption = right as OptionSetValue;
            if (leftOption != null || rightOption != null)
                return leftOption != null && rightOption != null && leftOption.Value == rightOption.Value;
            return Object.Equals(left, right);
        }
        static void ValidateUpdate(Entity target, Entity before, IEnumerable<string> businessFields, Guid initiatingUserId)
        {
            string primaryKey = target.LogicalName + "id";
            var platformFields = CreatePlatformFields.Concat(new[] { primaryKey }).ToArray();
            Fields(target, businessFields.Concat(platformFields));
            if (target.Contains(primaryKey) && (!(target[primaryKey] is Guid) || (Guid)target[primaryKey] != target.Id)) Deny();
            if (target.Contains("modifiedby"))
            {
                var actor = target.GetAttributeValue<EntityReference>("modifiedby");
                if (initiatingUserId == Guid.Empty || actor == null || actor.LogicalName != "systemuser" || actor.Id != initiatingUserId) Deny();
            }
            if (target.Contains("modifiedon"))
            {
                if (!(target["modifiedon"] is DateTime)) Deny();
                var timestamp = ((DateTime)target["modifiedon"]).ToUniversalTime();
                if (timestamp < DateTime.UtcNow.AddHours(-1) || timestamp > DateTime.UtcNow.AddMinutes(5)) Deny();
            }
            if (target.Contains("modifiedonbehalfby") && target["modifiedonbehalfby"] != null) Deny();
            foreach (string field in platformFields.Where(field => field != primaryKey && field != "modifiedby" && field != "modifiedon" && field != "modifiedonbehalfby"))
            {
                if (target.Contains(field) && (!before.Contains(field) || !SamePlatformValue(target[field], before[field]))) Deny();
            }
        }
        public static void Validate(string profile, string message, Entity target, Entity before)
        {
            Validate(profile, message, target, before, Guid.Empty);
        }
        public static void Validate(string profile, string message, Entity target, Entity before, Guid initiatingUserId)
        {
            if (profile != "office" && profile != "book") { Deny(); return; }
            bool office = profile == "office";
            if (message == "Create")
            {
                if (target.LogicalName == "gr_customer") { ValidateCreate(target, new[] { "gr_name" }, initiatingUserId); return; }
                if (target.LogicalName == "gr_site") { ValidateSiteCreate(target, initiatingUserId); return; }
                // Registration/dispatch require dedicated guarded operations. Do not authorize
                // generic Job/ledger/Email Dispatch creation merely from an Admin role.
                Deny(); return;
            }
            if (message != "Update" || before == null || before.Id != target.Id || before.LogicalName != target.LogicalName) { Deny(); return; }
            if (target.LogicalName == "gr_equipment") { ValidateUpdate(target, before, EquipmentDetails, initiatingUserId); ValidateEquipmentServicingStatus(target); return; }
            if (target.LogicalName == "gr_job")
            {
                if (before.GetAttributeValue<bool>("gr_registrationvoid")) Deny();
                ValidateUpdate(target, before, JobDetails.Concat(office ? new[] { "gr_gtentered", "gr_greentreestatus", "gr_greentreestatuscheckedon", "gr_timecloudentered" } : new string[0]), initiatingUserId);
                ValidateJobClassification(target, before);
                GreenTreeStatus(target, "gr_gtentered");
                return;
            }
            if (Ledgers.Contains(target.LogicalName))
            {
                var stage = before.GetAttributeValue<OptionSetValue>("gr_stage");
                if (stage == null || stage.Value != 122830000 || before.GetAttributeValue<EntityReference>("gr_registeredjob") != null || before.GetAttributeValue<EntityReference>("gr_promotedjob") != null) Deny();
                if (target.Contains("gr_stage") || target.Contains("gr_voidreason"))
                {
                    Fields(target, new[] { "gr_stage", "gr_voidreason" });
                    var next = target.GetAttributeValue<OptionSetValue>("gr_stage");
                    string reason = target.GetAttributeValue<string>("gr_voidreason");
                    // Require both markers to be present in the configured pre-image. Unknown is
                    // not evidence that entry in the external systems has not occurred.
                    if (!before.Contains("gr_entered") || !before.Contains("gr_timecloudentered") || before.GetAttributeValue<bool>("gr_entered") || before.GetAttributeValue<bool>("gr_timecloudentered") || next == null || next.Value != 122830003 || String.IsNullOrWhiteSpace(reason) || reason.Length > 1000) Deny();
                    return;
                }
                Fields(target, IntakeDetails.Concat(office ? new[] { "gr_entered", "gr_greentreestatus", "gr_greentreestatuscheckedon", "gr_timecloudentered" } : new string[0]));
                GreenTreeStatus(target, "gr_entered");
                return;
            }
            Deny();
        }
    }
}
