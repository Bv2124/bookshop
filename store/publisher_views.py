"""Marketplace endpoints: public publisher pages, publisher self-service and the
admin tools (applications, book review, payouts, reports).

Kept separate from views.py (which is already large); it imports shared helpers
from there, never the other way round.
"""
from __future__ import annotations

import csv
from decimal import Decimal

from django.conf import settings
from django.db.models import Count, Q, Sum
from django.http import HttpResponse
from rest_framework import exceptions, filters, generics, mixins, permissions, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from . import emails, publishing
from .access import owned_book_ids
from .models import Book, EarningEntry, Payout, Publisher
from .publisher_serializers import (
    AdminPublisherDetailSerializer,
    AdminPublisherSerializer,
    AdminPublisherUpdateSerializer,
    BookSubmissionSerializer,
    EarningEntrySerializer,
    NoteSerializer,
    PayoutCreateSerializer,
    PayoutSerializer,
    PublicPublisherDetailSerializer,
    PublicPublisherSerializer,
    PublisherApplySerializer,
    PublisherBookSerializer,
    PublisherProfileSerializer,
    ReasonSerializer,
)
from .bookstats import book_extras
from .serializers import BookListSerializer
from .views import IsSuperUser, _ProtectedDestroyMixin, ratings_for

ZERO = Decimal("0.00")


def _rule(fn, *args):
    """Run a publishing.* transition, turning a rule violation into a 400."""
    try:
        return fn(*args)
    except publishing.PublishingError as exc:
        raise exceptions.ValidationError({"detail": str(exc)})


# ---------------------------------------------------------------------------
# Permissions
# ---------------------------------------------------------------------------

class IsApprovedPublisher(permissions.BasePermission):
    """Signed in AND an approved publisher. Attaches the profile as
    ``request.publisher``."""

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        profile = getattr(user, "publisher_profile", None)
        if profile is None or not profile.is_approved:
            raise exceptions.PermissionDenied(
                {
                    "detail": "You need an approved publisher account for this.",
                    "code": "not_publisher",
                }
            )
        request.publisher = profile
        return True


# ---------------------------------------------------------------------------
# Public
# ---------------------------------------------------------------------------

def _live_books(publisher: Publisher):
    return (
        Book.objects.filter(publisher=publisher, is_published=True)
        .select_related("author", "publisher")
        .order_by("title")
    )


class PublicPublisherViewSet(viewsets.ReadOnlyModelViewSet):
    permission_classes = [permissions.AllowAny]
    lookup_field = "slug"
    filter_backends = [filters.SearchFilter]
    search_fields = ["display_name"]

    def get_queryset(self):
        qs = (
            Publisher.objects.filter(status=Publisher.Status.APPROVED)
            .annotate(book_count_n=Count("books", filter=Q(books__is_published=True)))
            .order_by("display_name")
        )
        if self.action == "list":
            qs = qs.filter(book_count_n__gt=0)
        return qs

    def get_serializer_class(self):
        return (
            PublicPublisherDetailSerializer
            if self.action == "retrieve"
            else PublicPublisherSerializer
        )

    def retrieve(self, request, *args, **kwargs):
        publisher = self.get_object()
        data = self.get_serializer(publisher).data
        books = list(_live_books(publisher)[:200])
        ids = [b.id for b in books]
        ctx = {
            "request": request,
            "ratings_by_book": ratings_for(ids),
            "owned_book_ids": owned_book_ids(request.user, ids),
            **book_extras(request.user, ids),
        }
        data["books"] = BookListSerializer(books, many=True, context=ctx).data
        return Response(data)


# ---------------------------------------------------------------------------
# Publisher self-service
# ---------------------------------------------------------------------------

class PublisherApplyView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        if emails.requires_verification(request.user):
            return Response(
                {
                    "detail": "Verify your email address before applying to sell.",
                    "code": "email_not_verified",
                },
                status=status.HTTP_403_FORBIDDEN,
            )
        serializer = PublisherApplySerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        publisher = serializer.save()
        return Response(
            PublisherProfileSerializer(publisher, context={"request": request}).data,
            status=status.HTTP_201_CREATED,
        )


class PublisherMeView(APIView):
    """The applicant's/publisher's own profile — available in every status so a
    pending or rejected applicant can see where they stand."""

    permission_classes = [permissions.IsAuthenticated]

    def _profile(self, request):
        profile = getattr(request.user, "publisher_profile", None)
        if profile is None:
            raise exceptions.NotFound("You haven't applied to sell yet.")
        return profile

    def get(self, request):
        return Response(
            PublisherProfileSerializer(self._profile(request), context={"request": request}).data
        )

    def patch(self, request):
        profile = self._profile(request)
        serializer = PublisherProfileSerializer(
            profile, data=request.data, partial=True, context={"request": request}
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class PublisherBookViewSet(_ProtectedDestroyMixin, viewsets.ModelViewSet):
    permission_classes = [IsApprovedPublisher]
    serializer_class = PublisherBookSerializer
    filter_backends = [filters.SearchFilter]
    search_fields = ["title", "author__name"]

    def get_queryset(self):
        qs = (
            Book.objects.filter(publisher=self.request.publisher)
            .select_related("author")
            .annotate(
                sales_count=Count(
                    "earning_entries",
                    filter=Q(earning_entries__kind=EarningEntry.Kind.SALE),
                )
            )
            .order_by("-created_at", "-id")
        )
        wanted = self.request.query_params.get("review_status")
        if wanted in Book.ReviewStatus.values:
            qs = qs.filter(review_status=wanted)
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["publisher"] = getattr(self.request, "publisher", None)
        return ctx

    def protected_delete_message(self, instance) -> str:
        return (
            "Readers already own this book, so it can't be deleted. "
            "Unpublish it instead."
        )

    def _respond(self, book):
        return Response(self.get_serializer(self.get_queryset().get(pk=book.pk)).data)

    @action(detail=True, methods=["post"])
    def submit(self, request, pk=None):
        book = _rule(publishing.submit_book, self.get_object())
        return self._respond(book)

    @action(detail=True, methods=["post"])
    def publish(self, request, pk=None):
        book = self.get_object()
        if book.review_status != Book.ReviewStatus.APPROVED:
            raise exceptions.ValidationError({"detail": "Only an approved book can be published."})
        book.is_published = True
        book.save(update_fields=["is_published"])
        return self._respond(book)

    @action(detail=True, methods=["post"])
    def unpublish(self, request, pk=None):
        book = self.get_object()
        if book.review_status != Book.ReviewStatus.APPROVED:
            raise exceptions.ValidationError({"detail": "Only an approved book can be unpublished."})
        book.is_published = False
        book.save(update_fields=["is_published"])
        return self._respond(book)


class PublisherSummaryView(APIView):
    permission_classes = [IsApprovedPublisher]

    def get(self, request):
        p = request.publisher
        counts = {s: 0 for s in Book.ReviewStatus.values}
        for row in Book.objects.filter(publisher=p).values("review_status").annotate(n=Count("id")):
            counts[row["review_status"]] = row["n"]
        recent = EarningEntry.objects.filter(publisher=p).order_by("-created_at", "-id")[:5]
        return Response(
            {
                "commission_percent": str(p.commission_percent),
                "balance": str(publishing.balance(p)),
                "lifetime_net": str(publishing.lifetime_net(p)),
                "paid_out": str(publishing.paid_out(p)),
                "sales_count": publishing.sales_count(p),
                "books": counts,
                "recent": EarningEntrySerializer(recent, many=True).data,
            }
        )


class PublisherEarningsView(generics.ListAPIView):
    permission_classes = [IsApprovedPublisher]
    serializer_class = EarningEntrySerializer

    def get_queryset(self):
        return EarningEntry.objects.filter(publisher=self.request.publisher).order_by(
            "-created_at", "-id"
        )


def _payouts_qs(publisher):
    return (
        Payout.objects.filter(publisher=publisher)
        .annotate(entry_count=Count("entries"))
        .order_by("-created_at", "-id")
    )


class PublisherPayoutsView(APIView):
    permission_classes = [IsApprovedPublisher]

    def get(self, request):
        return Response(PayoutSerializer(_payouts_qs(request.publisher), many=True).data)


def _csv_response(filename: str, header: list[str], rows) -> HttpResponse:
    resp = HttpResponse(content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = f'attachment; filename="{filename}"'
    writer = csv.writer(resp)
    writer.writerow(header)
    for row in rows:
        writer.writerow([publishing.csv_safe(cell) for cell in row])
    return resp


class PublisherSalesReportView(APIView):
    permission_classes = [IsApprovedPublisher]

    def get(self, request):
        p = request.publisher
        monthly = publishing.monthly_report(p)
        by_book = publishing.by_book_report(p)
        if request.query_params.get("export") == "csv":
            rows = [["Month", m["month"], m["sales"], m["gross"], m["commission"], m["net"]] for m in monthly]
            rows += [["Book", b["title"], b["sales"], b["gross"], b["commission"], b["net"]] for b in by_book]
            return _csv_response(
                "vaasi-sales-report.csv",
                ["Section", "Name", "Sales", "Gross", "Commission", "Net"],
                rows,
            )
        return Response({"monthly": monthly, "by_book": by_book})


# ---------------------------------------------------------------------------
# Admin
# ---------------------------------------------------------------------------

class AdminPublisherViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Staff review applications and see balances; only superusers change money
    settings (commission) or record payouts."""

    permission_classes = [permissions.IsAdminUser]
    http_method_names = ["get", "patch", "post", "head", "options"]
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["display_name", "user__username", "user__email"]
    # ?ordering=display_name|-created_at|-balance_amt … (default: newest first).
    ordering_fields = ["display_name", "created_at", "balance_amt", "id"]
    ordering = ["-created_at", "-id"]

    def get_queryset(self):
        qs = publishing.annotate_publishers(
            Publisher.objects.select_related("user", "user__email_verification")
        ).order_by("-created_at", "-id")
        wanted = self.request.query_params.get("status")
        if wanted in Publisher.Status.values:
            qs = qs.filter(status=wanted)
        return qs

    def get_serializer_class(self):
        if self.action == "list":
            return AdminPublisherSerializer
        if self.action == "partial_update":
            return AdminPublisherUpdateSerializer
        return AdminPublisherDetailSerializer

    def _detail(self, pk):
        return Response(
            AdminPublisherDetailSerializer(
                self.get_queryset().get(pk=pk), context={"request": self.request}
            ).data
        )

    def partial_update(self, request, *args, **kwargs):
        publisher = self.get_object()
        if "commission_override" in request.data and not request.user.is_superuser:
            raise exceptions.PermissionDenied("Only a superuser can change a publisher's commission.")
        serializer = AdminPublisherUpdateSerializer(publisher, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return self._detail(publisher.pk)

    # -- lifecycle ---------------------------------------------------------
    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        _rule(publishing.approve_publisher, self.get_object())
        return self._detail(pk)

    @action(detail=True, methods=["post"])
    def reinstate(self, request, pk=None):
        _rule(publishing.reinstate_publisher, self.get_object())
        return self._detail(pk)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        body = ReasonSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        _rule(publishing.reject_publisher, self.get_object(), body.validated_data["reason"])
        return self._detail(pk)

    @action(detail=True, methods=["post"])
    def suspend(self, request, pk=None):
        body = ReasonSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        _rule(publishing.suspend_publisher, self.get_object(), body.validated_data["reason"])
        return self._detail(pk)

    # -- money -------------------------------------------------------------
    @action(detail=True, methods=["get"])
    def earnings(self, request, pk=None):
        publisher = self.get_object()
        qs = EarningEntry.objects.filter(publisher=publisher).order_by("-created_at", "-id")
        page = self.paginate_queryset(qs)
        return self.get_paginated_response(EarningEntrySerializer(page, many=True).data)

    @action(detail=True, methods=["get", "post"])
    def payouts(self, request, pk=None):
        publisher = self.get_object()
        if request.method == "GET":
            return Response(PayoutSerializer(_payouts_qs(publisher), many=True).data)
        if not IsSuperUser().has_permission(request, self):
            raise exceptions.PermissionDenied("Only a superuser can record payouts.")
        body = PayoutCreateSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        payout = _rule(
            lambda: publishing.record_payout(
                publisher,
                reference=body.validated_data["reference"],
                note=body.validated_data["note"],
                by=request.user,
            )
        )
        payout.entry_count = payout.entries.count()
        return Response(PayoutSerializer(payout).data, status=status.HTTP_201_CREATED)


class AdminBookSubmissionViewSet(
    mixins.ListModelMixin, viewsets.GenericViewSet
):
    permission_classes = [permissions.IsAdminUser]
    serializer_class = BookSubmissionSerializer
    filter_backends = [filters.SearchFilter, filters.OrderingFilter]
    search_fields = ["title", "author__name", "publisher__display_name"]
    # ?ordering=created_at|-updated_at|title … (default: oldest first — a queue).
    ordering_fields = ["created_at", "updated_at", "title", "id"]
    ordering = ["created_at", "id"]

    def get_queryset(self):
        qs = (
            Book.objects.filter(publisher__isnull=False)
            .select_related("author", "publisher", "category")
            .order_by("created_at", "id")
        )
        wanted = self.request.query_params.get("status", Book.ReviewStatus.PENDING)
        if wanted != "all":
            qs = qs.filter(review_status=wanted)
        return qs

    def _one(self, pk):
        return Response(BookSubmissionSerializer(
            Book.objects.select_related("author", "publisher", "category").get(pk=pk),
            context={"request": self.request},
        ).data)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        _rule(publishing.approve_book, self.get_object())
        return self._one(pk)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        body = NoteSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        _rule(publishing.reject_book, self.get_object(), body.validated_data["note"])
        return self._one(pk)


class AdminPublisherReportView(APIView):
    permission_classes = [permissions.IsAdminUser]

    def get(self, request):
        report = publishing.platform_report()
        if request.query_params.get("export") == "csv":
            rows = [
                [r["display_name"], r["sales"], r["gross"], r["commission"], r["net"], r["paid_out"], r["balance"]]
                for r in report["rows"]
            ]
            t = report["totals"]
            rows.append(["TOTAL", t["sales"], t["gross"], t["commission"], t["net"], t["paid_out"], t["balance"]])
            return _csv_response(
                "vaasi-publisher-report.csv",
                ["Publisher", "Sales", "Gross", "Commission", "Net", "Paid out", "Balance due"],
                rows,
            )
        return Response(report)
