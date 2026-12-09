package br.com.tenderradar.participation;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

public final class Participation {
    private Participation() {}

    public enum Stage { TRIAGE, PREPARING, SUBMITTED, FOLLOWING, CLOSED }
    public enum Decision { PARTICIPATE, SKIP }
    public enum TaskStatus { OPEN, DONE, DISMISSED }
    public enum Outcome { WON, LOST, DISQUALIFIED, INELIGIBLE, CANCELLED, WITHDRAWN }
    public enum EventType { SESSION, REQUEST, DILIGENCE, QUALIFICATION, APPEAL, OTHER }

    public record Item(@NotNull UUID id, @Positive Integer pncpNumber, @NotBlank @Size(max = 300) String label,
                       boolean submitted, Outcome outcome) {}

    public record Task(@NotNull UUID id, @NotBlank @Size(max = 240) String title, @NotNull TaskStatus status,
                       Instant dueAt, UUID itemId, @Size(max = 4000) String note, @Size(max = 2048) String link) {}

    public record Event(@NotNull UUID id, @NotNull EventType type, @NotBlank @Size(max = 240) String title,
                        Instant dueAt, boolean resolved, @Size(max = 4000) String note, @Size(max = 2048) String link) {}

    public record Work(@NotNull Stage stage, Decision decision, @Size(max = 4000) String decisionReason,
                       @Size(max = 12000) String notes, Instant sentAt, @Size(max = 240) String protocol,
                       Instant sessionAt, boolean sessionDone, @Size(max = 4000) String closeReason,
                       @NotNull @Size(max = 500) List<@NotNull @Valid Item> items,
                       @NotNull @Size(max = 500) List<@NotNull @Valid Task> tasks,
                       @NotNull @Size(max = 500) List<@NotNull @Valid Event> events) {
        public static Work empty() {
            return new Work(Stage.TRIAGE, null, null, null, null, null, null, false, null, List.of(), List.of(), List.of());
        }

        void validate() {
            var itemIds = new HashSet<UUID>();
            var numbers = new HashSet<Integer>();
            for (Item item : items) {
                require(itemIds.add(item.id()), "Item ou lote duplicado.");
                require(item.pncpNumber() == null || numbers.add(item.pncpNumber()), "Item do PNCP duplicado.");
                require(item.outcome() == null || item.submitted(), "Registre resultado para itens enviados.");
            }

            var taskIds = new HashSet<UUID>();
            for (Task task : tasks) {
                require(taskIds.add(task.id()), "Tarefa duplicada.");
                require(task.itemId() == null || itemIds.contains(task.itemId()), "Item da tarefa não encontrado.");
                require(webLink(task.link()), "Use um link HTTP ou HTTPS na tarefa.");
            }

            var eventIds = new HashSet<UUID>();
            for (Event event : events) {
                require(eventIds.add(event.id()), "Registro duplicado.");
                require(webLink(event.link()), "Use um link HTTP ou HTTPS no registro.");
            }

            boolean submitted = items.stream().anyMatch(Item::submitted);
            require(submitted == (sentAt != null), "Informe o horário e os itens enviados juntos.");
            require(stage != Stage.SUBMITTED && stage != Stage.FOLLOWING || submitted,
                    "Informe quando enviou a proposta e marque pelo menos um item ou lote enviado.");
            if (stage == Stage.CLOSED && submitted) {
                require(items.stream().noneMatch(item -> item.submitted() && item.outcome() == null),
                        "Informe o desfecho de todos os itens enviados.");
            }
            if (stage == Stage.CLOSED && !submitted) {
                require(closeReason != null && !closeReason.isBlank(), "Informe por que a participação foi encerrada.");
            }
        }
    }

    public record Official(Instant opensAt, Instant closesAt, String status, boolean interrupted, String portalUrl,
                           List<OfficialItem> items, boolean detailsKnown, boolean itemsKnown) {
        public Official {
            items = items == null ? List.of() : List.copyOf(items);
        }

        boolean changedFrom(Official previous) {
            if (previous == null) return false;
            boolean detailsChanged = detailsKnown && previous.detailsKnown
                    && (!Objects.equals(opensAt, previous.opensAt) || !Objects.equals(closesAt, previous.closesAt)
                    || !Objects.equals(status, previous.status) || interrupted != previous.interrupted
                    || !Objects.equals(portalUrl, previous.portalUrl));
            return detailsChanged || itemsKnown && previous.itemsKnown && !items.equals(previous.items);
        }
    }
    public record OfficialItem(int number, String description) {}
    public record Entry(UUID tenderId, String title, String publisher, String uf, String source, String sourceUrl,
                 String tenderStatus, String sourceStatus, Instant tenderUpdatedAt, int tenderRevision, int officialRevision,
                 int reviewedTenderRevision, int reviewedOfficialRevision, int version,
                 Work work, Official official, Instant checkedAt, boolean failed, Instant updatedAt) {
        public boolean needsReview() {
            return tenderRevision > reviewedTenderRevision || officialRevision > reviewedOfficialRevision;
        }
    }

    public record History(int version, Instant at, String message) {}

    static boolean webLink(String link) {
        return link == null || link.isBlank() || link.matches("https?://[^\\s/]+[^\\s]*");
    }

    private static void require(boolean condition, String message) {
        if (!condition) {
            throw new IllegalArgumentException(message);
        }
    }
}
